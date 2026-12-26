import { beforeEach, describe, expect, it } from 'vitest';
import { type AgentDeps, type AgentEvent, compactMemory, contextUse, DEFAULT_STEPS, type Memory, MOST_STEPS, newMemory, readSteps, roomOf, runTurn, SYSTEM_PROMPT, toolBudget } from '../src/lib/agent';
import { capSummary, ceilingOf, clipMiddle, compact, estimateRequest, estimateTokens, filled, fitTranscript, keepOf, recentStart, summaryPrompt } from '../src/lib/compaction';
import { toWire, type Turn } from '../src/lib/conversation';
import { type ChatRequest, LlmError, type Reply, type WireMessage } from '../src/lib/llm';
import { panelState, runTool, TOOLS } from '../src/lib/tools';
import { SHOP, testPanel } from './panel';

/** The text of a message, with or without pictures and recordings beside it. */
const textOf = (message: WireMessage): string =>
  typeof message.content === 'string' ? message.content : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');

const say = (text: string): Reply => ({ text, calls: [], cut: false });
const use = (name: string, args: object, id = 'c1'): Reply => ({ text: '', calls: [{ id, name, arguments: JSON.stringify(args) }], cut: false });

const SUMMARY = '## Objective\n- A list of the tents with their prices\n\n## Page Facts\n- `li.product`: the 4 products';

/** A model that answers from a script, and remembers what it was sent. */
function scripted(script: (Reply | LlmError | ((request: ChatRequest) => Reply))[]) {
  const requests: ChatRequest[] = [];
  const chat = async (request: ChatRequest) => {
    requests.push(request);
    // A request for a summary is recognised by its instructions, whatever the script holds.
    const last = request.messages.at(-1);
    if (last?.role === 'user' && textOf(last).includes('structured summary')) return say(SUMMARY);
    const next = script.shift();
    if (!next) throw new Error('The script ran out');
    if (next instanceof LlmError) throw next;
    return typeof next === 'function' ? next(request) : next;
  };
  return { chat, requests };
}

function setup(script: Parameters<typeof scripted>[0]) {
  const panel = testPanel();
  const model = scripted(script);
  const events: AgentEvent[] = [];
  const deps: AgentDeps = {
    tools: TOOLS,
    chat: model.chat,
    run: (name, args, budget) => runTool(panel, name, args, budget),
    state: (budget) => panelState(panel, budget),
  };
  const memory = newMemory();
  const turn = (text: string, window = 32768, signal?: AbortSignal) =>
    runTurn(memory, text, deps, { window, autoCompact: true, onEvent: (event) => events.push(event), signal });
  return { panel, memory, deps, events, turn, requests: model.requests };
}

const user = (text: string): Turn => ({ role: 'user', text });
const assistant = (text: string): Turn => ({ role: 'assistant', text, calls: [] });
const called = (name: string, args: string, id = 'c1'): Turn => ({ role: 'assistant', text: '', calls: [{ id, name, arguments: args }] });
const result = (text: string, id = 'c1'): Turn => ({ role: 'tool', id, name: 'x', text });

beforeEach(() => {
  document.body.innerHTML = SHOP;
});

describe('the conversation as messages', () => {
  it('shows the panel only with the newest user message', () => {
    const wire = toWire(
      [{ role: 'user', text: 'first', state: 'OLD STATE' }, assistant('ok'), { role: 'user', text: 'second', state: 'NEW STATE' }],
      { system: 'SYS', textTools: false },
    );
    expect(wire.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(textOf(wire[1]!)).toBe('first');
    expect(textOf(wire[3]!)).toBe('<panel-state>\nNEW STATE\n</panel-state>\n\nsecond');
  });

  it('sends tool calls the regular way', () => {
    const wire = toWire([user('go'), called('test_selector', '{"selector":"li"}'), result('4 matches')], { system: 'SYS', textTools: false });
    expect(wire[2]).toEqual({
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'test_selector', arguments: '{"selector":"li"}' } }],
    });
    expect(wire[3]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '4 matches' });
  });

  it('writes tool calls as text for a model without tool support, keeping the speakers in turns', () => {
    const wire = toWire([user('go'), called('get_rows', '{}'), result('row 1'), user('and now?')], { system: 'SYS', textTools: true });
    expect(wire.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(textOf(wire[2]!)).toBe('<tool_call>{"name": "get_rows", "arguments": {}}</tool_call>');
    expect(textOf(wire[3]!)).toBe('<tool_result name="x">\nrow 1\n</tool_result>\n\nand now?');
  });

  it('opens with the checkpoint after a compaction', () => {
    const wire = toWire([{ role: 'checkpoint', summary: 'SUMMARY', recent: '[User]: hi' }, user('next')], { system: 'SYS', textTools: false });
    expect(wire).toHaveLength(2);
    expect(textOf(wire[1]!)).toContain('<conversation-checkpoint>');
    expect(textOf(wire[1]!)).toContain('<summary>\nSUMMARY\n</summary>');
    expect(textOf(wire[1]!)).toContain('<recent-context>\n[User]: hi\n</recent-context>');
    expect(textOf(wire[1]!).endsWith('next')).toBe(true);
  });
});

describe('compaction', () => {
  it('keeps room for the reply', () => {
    expect(ceilingOf(8192)).toBe(8192 - 2048);
    expect(ceilingOf(65536)).toBe(65536 - 9830);
    expect(ceilingOf(3000)).toBe(3000 - 450); // too small to give up the minimum: the share only
    expect(ceilingOf(0)).toBe(Number.POSITIVE_INFINITY);
    expect(keepOf(8192)).toBe(1228);
    expect(keepOf(1_000_000)).toBe(15_000);
    // With the instructions and tools counted, a fifth of what is left for the conversation.
    expect(keepOf(8192, 1500)).toBe(300);
    expect(toolBudget(32768)).toBe(6000);
    expect(toolBudget(8192)).toBe(3277);
    // One tool answer takes at most a quarter of the room, and is never cut below 1200 characters.
    expect(toolBudget(8192, 1500)).toBe(1500);
    expect(toolBudget(8192, 100)).toBe(1200);
    expect(estimateTokens('12345678')).toBe(2);
  });

  it('cuts long text in the middle', () => {
    const cut = clipMiddle('a'.repeat(500) + 'b'.repeat(500), 100);
    expect(cut.startsWith('a'.repeat(50))).toBe(true);
    expect(cut.endsWith('b'.repeat(50))).toBe(true);
    expect(cut).toContain('[… 900 characters omitted …]');
    expect(clipMiddle('short', 100)).toBe('short');
  });

  const long = (letter: string, chars: number) => letter.repeat(chars);
  const exchange = (n: number, output = 2000): Turn[] => [
    user(`question ${n}`),
    called('get_html', `{"selector":"li.item-${n}"}`),
    result(long('h', output)),
    assistant(`answer ${n}`),
  ];

  it('gives the whole conversation as text when it fits', () => {
    const fitted = fitTranscript(exchange(1, 20), 1000);
    expect(fitted).toEqual({
      text: '[User]: question 1\n[Assistant tool call]: get_html({"selector":"li.item-1"})\n[Tool result]: hhhhhhhhhhhhhhhhhhhh\n[Assistant]: answer 1',
      omitted: 0,
    });
  });

  it('shortens the oldest exchanges first, one level at a time', () => {
    const turns = [...exchange(1), ...exchange(2), ...exchange(3)];
    // Room for two whole exchanges and a cut one: only the oldest loses detail.
    const some = fitTranscript(turns, 1250, 200)!;
    expect(some.omitted).toBe(0);
    expect(some.text).toContain('[… 1800 characters omitted …]');
    expect(some.text.match(/characters omitted/g)).toHaveLength(1);
    expect(some.text).toContain(long('h', 2000));

    // Less room: tool results go, the questions and answers stay.
    const less = fitTranscript(turns, 120, 200)!;
    expect(less.text).toContain('[Tool result omitted]');
    expect(less.text).toContain('[User]: question 1');
    expect(less.text).toContain('[Assistant]: answer 3');

    // Hardly any room: old exchanges are left out and counted, the newest stays.
    const least = fitTranscript(turns, 16, 200)!;
    expect(least.text.startsWith('[2 older exchanges omitted]')).toBe(true);
    expect(least.text).toContain('question 3');
    expect(least.text).not.toContain('question 1');

    expect(fitTranscript(turns, 3, 200)).toBeNull();
  });

  it('keeps the newest messages word for word', () => {
    const turns = [...exchange(1), ...exchange(2), ...exchange(3)];
    // Only the last answer fits in the room.
    expect(recentStart(turns, 10, false)).toBe(11);
    // Everything fits: only the latest exchange is kept, not the conversation twice.
    expect(recentStart(turns, 100_000, false)).toBe(8);
    // A single exchange: summarised whole, unless an earlier checkpoint kept text.
    expect(recentStart(exchange(1), 100_000, false)).toBe(4);
    expect(recentStart(exchange(1), 100_000, true)).toBe(0);
    // In the middle of the work its steps are what the model carries on from: they are kept.
    expect(recentStart(exchange(1).slice(0, 3), 100_000, false)).toBe(0);
  });

  it('leaves half of the room free after a summary', async () => {
    const asked: string[] = [];
    const wordy = `${SUMMARY}\n${'- `li.fact`: one more thing found out about the page\n'.repeat(200)}`;
    const done = await compact([...exchange(1), ...exchange(2), ...exchange(3)], {
      window: 8192,
      room: 1500,
      ask: async (messages) => {
        asked.push(textOf(messages[1]!));
        return wordy;
      },
    });
    const checkpoint = done!.history[0] as Extract<Turn, { role: 'checkpoint' }>;
    // A fifth of the room for the newest messages, three tenths for the summary: what is over is cut off.
    expect(estimateTokens(checkpoint.recent)).toBeLessThanOrEqual(300);
    expect(estimateTokens(checkpoint.summary)).toBeLessThanOrEqual(450 + 30);
    expect(checkpoint.summary.startsWith('## Objective')).toBe(true);
    expect(checkpoint.summary).toContain('the rest was left out');
    expect(asked[0]).toContain('Keep the whole summary under 270 words');
    // With room to spare the model is not told a length, and its summary stays whole.
    expect(summaryPrompt(false)).not.toContain('Keep the whole summary under');
    expect(capSummary(SUMMARY, 450)).toBe(SUMMARY);
  });

  it('keeps the newest step beside a summary made in the middle of the work', async () => {
    const working = [user('get the tents'), called('get_html', '{"selector":"ul.shop"}'), result('<ul class="shop">…</ul>')];
    const done = await compact(working, { window: 8192, ask: async () => SUMMARY });
    expect((done!.history[0] as { recent: string }).recent).toBe(
      '[User]: get the tents\n[Assistant tool call]: get_html({"selector":"ul.shop"})\n[Tool result]: <ul class="shop">…</ul>',
    );

    // A step larger than what may be kept is kept cut: the model still sees what it did last.
    const large = [user('get the tents'), called('get_html', '{"selector":"body"}'), result(long('h', 8000))];
    const cut = await compact(large, { window: 8192, room: 1500, ask: async () => SUMMARY });
    const recent = (cut!.history[0] as { recent: string }).recent;
    expect(recent).toContain('[Assistant tool call]: get_html({"selector":"body"})');
    expect(recent).toContain('characters omitted');
    expect(estimateTokens(recent)).toBeLessThanOrEqual(300);
  });

  it('asks for a summary in a fixed form', () => {
    expect(summaryPrompt(false)).toContain('## Objective');
    expect(summaryPrompt(false)).toContain('## Page Facts');
    expect(summaryPrompt(false)).toContain('Do not continue the task or call tools.');
    expect(summaryPrompt(true)).toContain('Update the existing checkpoint');
    expect(filled(SUMMARY)).toBe(true);
    expect(filled('Sure! Here is what happened so far.')).toBe(false);
  });

  it('replaces the conversation by a summary and its newest part', async () => {
    const sent: WireMessage[][] = [];
    const done = await compact([...exchange(1, 4000), ...exchange(2, 4000), ...exchange(3, 4000)], {
      window: 8192,
      ask: async (messages) => {
        sent.push(messages);
        return SUMMARY;
      },
    });
    expect(done?.summarised).toBe(true);
    expect(done?.history).toHaveLength(1);
    const checkpoint = done!.history[0] as Extract<Turn, { role: 'checkpoint' }>;
    expect(checkpoint.summary).toBe(SUMMARY);
    expect(checkpoint.recent).toContain('[User]: question 3');
    expect(checkpoint.recent).not.toContain('question 2');
    // The model was shown the whole conversation, then the instructions.
    expect(sent).toHaveLength(1);
    expect(textOf(sent[0]![1]!)).toContain('[User]: question 1');
    expect(textOf(sent[0]![1]!)).toContain('You MUST summarize the conversation above');
    expect(estimateRequest(sent[0]!)).toBeLessThanOrEqual(ceilingOf(8192));
  });

  it('builds on the previous checkpoint the next time', async () => {
    const sent: WireMessage[][] = [];
    const done = await compact([{ role: 'checkpoint', summary: 'OLD SUMMARY', recent: '[User]: earlier question' }, ...exchange(4), ...exchange(5)], {
      window: 8192,
      ask: async (messages) => {
        sent.push(messages);
        return SUMMARY;
      },
    });
    const text = textOf(sent[0]![1]!);
    expect(text).toContain('<summary>\nOLD SUMMARY\n</summary>');
    expect(text).toContain('[User]: earlier question');
    expect(text).toContain('Update the existing checkpoint');
    expect(text.indexOf('earlier question')).toBeLessThan(text.indexOf('question 4'));
    expect((done!.history[0] as { recent: string }).recent).toContain('question 5');
  });

  it('asks once more when the model ignores the form, and takes its own words if it must', async () => {
    const replies = ['Sure, I can do that!', SUMMARY];
    const nudged = await compact([...exchange(1), ...exchange(2)], { window: 8192, ask: async () => replies.shift()! });
    expect((nudged!.history[0] as { summary: string }).summary).toBe(SUMMARY);

    const prose = `The user wants the tents and their prices. ${'The products are in li.product. '.repeat(4)}`;
    const own = await compact([...exchange(1), ...exchange(2)], { window: 8192, ask: async () => prose });
    expect(own).toMatchObject({ summarised: true });
    expect((own!.history[0] as { summary: string }).summary).toBe(prose.trim());
  });

  it('carries on without a summary when the model cannot write one', async () => {
    const done = await compact([...exchange(1), ...exchange(2), ...exchange(3)], {
      window: 8192,
      ask: async () => {
        throw new LlmError('unreachable', 'gone');
      },
    });
    expect(done?.summarised).toBe(false);
    const checkpoint = done!.history[0] as Extract<Turn, { role: 'checkpoint' }>;
    expect(checkpoint.summary).toContain('No summary');
    expect(checkpoint.recent).toContain('question 3');
  });

  it('aims lower each time the server says the request is too long', async () => {
    const sizes: number[] = [];
    const done = await compact([...exchange(1, 6000), ...exchange(2, 6000), ...exchange(3, 6000)], {
      window: 8192,
      ask: async (messages) => {
        sizes.push(estimateRequest(messages));
        if (sizes.length < 3) throw new LlmError('too-long', 'exceeds the available context size');
        return SUMMARY;
      },
    });
    expect(done?.summarised).toBe(true);
    expect(sizes).toHaveLength(3);
    expect(sizes[1]!).toBeLessThanOrEqual(sizes[0]! * 0.85 + 1);
    expect(sizes[2]!).toBeLessThanOrEqual(sizes[1]! * 0.7 + 1);
  });

  it('has nothing to do for a conversation that has barely begun', async () => {
    expect(await compact([user('hi')], { window: 8192, ask: async () => SUMMARY })).toBeNull();
    await expect(
      compact([...exchange(1), ...exchange(2)], {
        window: 8192,
        ask: async () => {
          throw new LlmError('stopped', 'Stopped.');
        },
      }),
    ).rejects.toMatchObject({ kind: 'stopped' });
  });
});

describe('a turn with the assistant', () => {
  it('sends the selection along, runs the tools the model asks for, and stops at its answer', async () => {
    const t = setup([
      use('page_overview', {}),
      use('select_items', { selector: 'li.product' }, 'c2'),
      use('set_fields', { fields: [{ name: 'price', selector: '.price', pattern: '(\\d+,\\d+)' }] }, 'c3'),
      say('You now have the 4 products, each with its price.'),
    ]);
    await t.turn('I want the products with their prices');

    // What the model was told first: its instructions, the tools, and the (empty) panel.
    const first = t.requests[0]!;
    expect(first.messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(first.tools?.map((tool) => tool.name)).toContain('select_items');
    expect(textOf(first.messages[1]!)).toContain('<panel-state>');
    expect(textOf(first.messages[1]!)).toContain('Selection: nothing is selected yet.');
    expect(textOf(first.messages[1]!).endsWith('I want the products with their prices')).toBe(true);

    // What it saw after selecting: the new state, with the HTML of an item to build fields from.
    const afterSelect = t.requests[2]!.messages.at(-1)!;
    expect(afterSelect).toMatchObject({ role: 'tool', tool_call_id: 'c2' });
    expect(textOf(afterSelect)).toContain('It matches 4 items');
    expect(textOf(afterSelect)).toContain('<span class="price" itemprop="price">EUR 129,90</span>');

    // And the panel really changed.
    const view = t.panel.view();
    expect(view.source?.selector).toBe('li.product');
    expect(view.kept.map((row) => row.fields?.price)).toEqual(['129,90', '45,00', '9,50', '']);

    expect(t.events.filter((event) => event.type === 'result').map((event) => (event.type === 'result' ? event.outcome.short : ''))).toEqual([
      'Looked over the page',
      'Selected 4 items with `li.product`',
      'Set 1 field: price',
    ]);
    expect(t.events.at(-1)).toEqual({ type: 'said', text: 'You now have the 4 products, each with its price.' });
    expect(t.memory.history.map((turn) => turn.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'tool', 'assistant', 'tool', 'assistant']);
  });

  it('shows the model what the user selected, with what is wrong with it', async () => {
    const t = setup([say('Three of your four rows have a price; the Lantern has none on the page.')]);
    await t.panel.select('li.product', false);
    await t.panel.setFields([{ name: 'price', selector: '.price', take: 'text', attr: '', pattern: '' }]);
    await t.turn('is anything wrong with my selection?');
    const state = textOf(t.requests[0]!.messages[1]!);
    expect(state).toContain('Selection: `li.product`');
    expect(state).toContain('- price: the text of `.price` (empty in 1 of 4 rows)');
    expect(state).toContain('HTML of the first selected item:');
    expect(state).toContain('Note: The field "price" is empty in 1 of 4 rows');
  });

  it('tells the model about a tool call it got wrong, and lets it try again', async () => {
    const t = setup([
      { text: '', calls: [{ id: 'c1', name: 'select_items', arguments: '{"selector": ' }], cut: false },
      use('select_items', { selector: 'li.nothing' }, 'c2'),
      use('select_items', { selector: 'li.product' }, 'c3'),
      use('select_items', { selector: 'li.product' }, 'c4'),
      say('Done.'),
    ]);
    await t.turn('get the products');
    const results = t.memory.history.filter((turn) => turn.role === 'tool');
    expect(results[0]).toMatchObject({ failed: true, text: expect.stringContaining('not valid JSON') });
    expect(results[1]).toMatchObject({ failed: true, text: expect.stringContaining('matches nothing') });
    expect(results[2]).not.toHaveProperty('failed');
    expect(results[3]).toMatchObject({ failed: true, text: expect.stringContaining('You just did exactly this') });
    expect(t.panel.view().total).toBe(4);
  });

  it('explains the tools in words to a model that cannot be given them', async () => {
    const t = setup([
      new LlmError('no-tools', 'gemma does not support tools'),
      (request) => {
        expect(request.tools).toBeNull();
        expect(textOf(request.messages[0]!)).toContain('<tool_call>{"name": "tool_name"');
        expect(textOf(request.messages[0]!)).toContain('- select_items:');
        return { text: '', calls: [{ id: 'call_1', name: 'select_items', arguments: '{"selector":"li.product"}' }], cut: false };
      },
      (request) => {
        expect(request.messages.at(-1)!.role).toBe('user');
        expect(textOf(request.messages.at(-1)!)).toContain('<tool_result name="select_items">');
        return say('Selected the 4 products.');
      },
    ]);
    await t.turn('get the products');
    expect(t.memory.textTools).toBe(true);
    expect(t.events.some((event) => event.type === 'text-tools')).toBe(true);
    expect(t.panel.view().total).toBe(4);
  });

  it('corrects its size estimates by what the server counts', async () => {
    const t = setup([{ ...say('Hello.'), usage: { prompt: 4000, completion: 10 } }]);
    await t.turn('hi');
    const estimated = estimateRequest(t.requests[0]!.messages, t.requests[0]!.tools);
    expect(t.memory.ratio).toBeCloseTo(4000 / estimated, 5);
    expect(t.events.filter((event) => event.type === 'size').at(-1)).toEqual({ type: 'size', used: 4010, ceiling: ceilingOf(32768) });
  });

  it('summarises the conversation before it outgrows the window', async () => {
    const t = setup(Array.from({ length: 12 }, (_, n) => (n % 2 ? say(`Answer ${n}.`) : use('get_html', { selector: 'ul.shop', number: n + 1 }))));
    const window = 8192;
    for (let n = 0; n < 6; n++) await t.turn(`Question ${n}: tell me about the page again, please. ${'More detail. '.repeat(200)}`, window);

    const compacted = t.events.filter((event) => event.type === 'compacted');
    expect(compacted.length).toBeGreaterThanOrEqual(1);
    expect(compacted[0]).toMatchObject({ summarised: true, summary: SUMMARY });
    expect(t.memory.history[0]).toMatchObject({ role: 'checkpoint', summary: SUMMARY });
    // No request for an answer was ever larger than the window allows.
    const answers = t.requests.filter((request) => request.tools);
    expect(Math.max(...answers.map((request) => estimateRequest(request.messages, request.tools)))).toBeLessThan(ceilingOf(window));
    // The newest question is still there, word for word, with the panel's state.
    expect(answers.at(-1)!.messages.some((message) => message.role === 'user' && textOf(message).includes('Question 5'))).toBe(true);
    expect(contextUse(t.memory, t.deps)).toBeLessThan(ceilingOf(window));
  });

  it('carries on in the middle of the work after a summary', async () => {
    const t = setup([
      use('get_html', { selector: 'ul.shop' }, 'a'),
      use('get_html', { selector: 'li.product' }, 'b'),
      use('page_overview', {}, 'c'),
      use('test_selector', { selector: 'li.product' }, 'd'),
      say('All done.'),
    ]);
    // A window so small that the tool results overflow it within one turn.
    t.memory.ratio = 1.25;
    await t.turn('look at everything', 8192);
    expect(t.events.some((event) => event.type === 'compacted')).toBe(true);
    const carried = t.requests.filter((request) => request.tools).find((request) => request.messages.some((m) => textOf(m).includes('Carry on with what I last asked')));
    expect(carried).toBeDefined();
    const told = textOf(carried!.messages[1]!);
    expect(told).toContain('<conversation-checkpoint>');
    expect(told).toContain('<panel-state>');
    // The request goes with it word for word, and so does the step the model took last.
    expect(told).toContain('This is what I last asked:\nlook at everything');
    expect(told).toContain('<recent-context>');
    expect(told).toContain('[Assistant tool call]:');
    // Every request for an answer fitted, and a summary made room for more than itself.
    const answers = t.requests.filter((request) => request.tools);
    expect(Math.max(...answers.map((request) => estimateRequest(request.messages, request.tools) * 1.25))).toBeLessThan(ceilingOf(8192));
    expect(t.events.filter((event) => event.type === 'compacted').length).toBeLessThan(answers.length - 1);
    expect(t.events.at(-1)).toEqual({ type: 'said', text: 'All done.' });
  });

  it('stops when a summary cannot make room, instead of summarising at every step', async () => {
    const t = setup([use('get_html', { selector: 'ul.shop' }, 'a'), use('get_html', { selector: 'li.product' }, 'b'), say('All done.')]);
    // The instructions and the tools alone are more than may be sent: nothing a summary leaves out helps.
    t.memory.ratio = 3;
    expect(roomOf(t.memory, t.deps, 8192)).toBe(0);
    await expect(t.turn('look at everything', 8192)).rejects.toMatchObject({ kind: 'no-room', message: expect.stringContaining('too small') });
    expect(t.events.filter((event) => event.type === 'compacted')).toHaveLength(1);
    // One request for an answer went out, not one after every summary.
    expect(t.requests.filter((request) => request.tools)).toHaveLength(1);
    expect(t.memory.history.map((turn) => turn.role)).toEqual(['checkpoint']);
  });

  it('works with the window as it becomes known in the middle of a turn', async () => {
    const t = setup([use('get_html', { selector: 'ul.shop' }, 'a'), say('All done.')]);
    // A server knows the window only once the model is loaded: after the first reply.
    let window = 8192;
    await runTurn(t.memory, 'look at the shop', t.deps, {
      window: () => window,
      autoCompact: true,
      onEvent: (event) => {
        if (event.type === 'said') window = 32768;
        t.events.push(event);
      },
    });
    const ceilings = t.events.filter((event) => event.type === 'size').map((event) => (event.type === 'size' ? event.ceiling : 0));
    expect(ceilings).toEqual([ceilingOf(8192), ceilingOf(32768)]);
  });

  it('summarises and tries again when the server says the conversation is too long', async () => {
    const t = setup([say('First answer.'), say('Second answer.'), new LlmError('too-long', 'exceeds the available context size'), say('Third answer.')]);
    await t.turn('one');
    await t.turn('two');
    await t.turn('three');
    expect(t.events.filter((event) => event.type === 'compacted')).toHaveLength(1);
    expect(t.events.at(-1)).toEqual({ type: 'said', text: 'Third answer.' });
    expect(t.memory.history.map((turn) => turn.role)).toEqual(['checkpoint', 'user', 'assistant']);
    expect(t.memory.history[1]).toMatchObject({ text: 'three' });
  });

  it('summarises on request', async () => {
    const t = setup([say('First answer.'), say('Second answer.')]);
    await t.turn('one');
    await t.turn('two');
    const events: AgentEvent[] = [];
    expect(await compactMemory(t.memory, t.deps, { window: 8192, onEvent: (event) => events.push(event) })).toBe(true);
    expect(t.memory.history).toEqual([{ role: 'checkpoint', summary: SUMMARY, recent: '[User]: two\n[Assistant]: Second answer.' }]);
    expect(events.map((event) => event.type)).toEqual(['compacting', 'compacted', 'size']);

    const empty: Memory = newMemory();
    expect(await compactMemory(empty, t.deps, { window: 8192, onEvent: () => {} })).toBe(false);
  });

  it('stops when the user says so, leaving a conversation that can go on', async () => {
    const controller = new AbortController();
    const t = setup([
      {
        text: '',
        calls: [
          { id: 'a', name: 'page_overview', arguments: '{}' },
          { id: 'b', name: 'select_items', arguments: '{"selector":"li.product"}' },
        ],
        cut: false,
      },
    ]);
    const original = t.deps.run;
    t.deps.run = async (name, args, budget) => {
      controller.abort();
      return original(name, args, budget);
    };
    await expect(t.turn('go', 32768, controller.signal)).rejects.toMatchObject({ kind: 'stopped' });
    // Both calls have an answer, so the next request is well formed. The second was never run.
    expect(t.memory.history.filter((turn) => turn.role === 'tool')).toHaveLength(2);
    expect(t.panel.view().source).toBeNull();
  });

  it('gives up politely on a model that says nothing, and after too many steps', async () => {
    const silent = setup([say(''), say('')]);
    await silent.turn('hello?');
    expect(silent.events.at(-1)).toMatchObject({ type: 'said', text: expect.stringContaining('gave no answer') });

    const busy = setup(Array.from({ length: 20 }, (_, n) => use('test_selector', { selector: `li:nth-child(${n + 1})` }, `c${n}`)));
    await busy.turn('keep going');
    expect(busy.events.at(-1)).toEqual({ type: 'limit', steps: 14 });
  });

  it('stops after the number of steps that is set, and not at all when there is no limit', async () => {
    const calls = (count: number) => Array.from({ length: count }, (_, n) => use('test_selector', { selector: `li:nth-child(${n + 1})` }, `c${n}`));
    const run = (t: ReturnType<typeof setup>, maxSteps: number) =>
      runTurn(t.memory, 'keep going', t.deps, { window: 32768, autoCompact: true, maxSteps, onEvent: (event) => t.events.push(event) });

    const short = setup(calls(10));
    await run(short, 3);
    expect(short.events.at(-1)).toEqual({ type: 'limit', steps: 3 });
    expect(short.requests).toHaveLength(3);

    // Far more steps than the usual number, then the model is done: nothing cuts it short.
    const long = setup([...calls(40), say('All done.')]);
    await run(long, 0);
    expect(long.requests).toHaveLength(41);
    expect(long.events.some((event) => event.type === 'limit')).toBe(false);
    expect(long.events.at(-1)).toMatchObject({ type: 'said', text: 'All done.' });
  });

  it('reads a number of steps: none for no limit, the usual one for nonsense', () => {
    expect(readSteps(0)).toBe(0);
    expect(readSteps(30)).toBe(30);
    expect(readSteps(7.6)).toBe(8);
    expect(readSteps(100000)).toBe(MOST_STEPS);
    expect(readSteps(-1)).toBe(DEFAULT_STEPS);
    expect(readSteps(undefined)).toBe(DEFAULT_STEPS);
    expect(readSteps('40')).toBe(DEFAULT_STEPS);
    expect(readSteps(Number.NaN)).toBe(DEFAULT_STEPS);
  });

  it('passes on what the model thinks as it comes, and does not send it back', async () => {
    const panel = testPanel();
    const requests: ChatRequest[] = [];
    const replies: Reply[] = [
      { ...use('select_items', { selector: 'li.product' }), thinking: 'The products are list items.' },
      { ...say('Selected 4 products.'), thinking: 'That worked.' },
    ];
    const events: AgentEvent[] = [];
    const deps: AgentDeps = {
      tools: TOOLS,
      chat: async (request, on) => {
        requests.push(request);
        const reply = replies.shift()!;
        on.thinking?.(reply.thinking!.slice(0, 8));
        on.thinking?.(reply.thinking!);
        return reply;
      },
      run: (name, args, budget) => runTool(panel, name, args, budget),
      state: (budget) => panelState(panel, budget),
    };
    await runTurn(newMemory(), 'get the products', deps, { window: 32768, autoCompact: true, onEvent: (event) => events.push(event) });

    const thought = events.flatMap((event) => (event.type === 'thinking' ? [event.text] : []));
    expect(thought).toEqual(['The prod', 'The products are list items.', 'That wor', 'That worked.']);
    // Each thinking comes before what it led to.
    const order = events.map((event) => event.type).filter((type) => ['thinking', 'call', 'said'].includes(type));
    expect(order).toEqual(['thinking', 'thinking', 'said', 'call', 'thinking', 'thinking', 'said']);
    // Thinking is for the user to read. It takes no room in the conversation that is sent.
    expect(JSON.stringify(requests[1]!.messages)).not.toContain('list items');
  });
});

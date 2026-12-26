import { beforeEach, describe, expect, it } from 'vitest';
import { type AgentDeps, type AgentEvent, newMemory, runTurn, SYSTEM_PROMPT } from '../src/lib/agent';
import type { Turn } from '../src/lib/conversation';
import { type ChatRequest, LlmError, type Reply, type WireMessage } from '../src/lib/llm';
import {
  addNote,
  BACKUP_KIND,
  emptyNotebook,
  isNoteTool,
  MAX_NOTE_CHARS,
  MAX_NOTES,
  MEMORY_RULES,
  memoryAsText,
  mergeNotes,
  notesAsBackup,
  notesAsMarkdown,
  readBackup,
  type Note,
  NOTE_TOOLS,
  type Notebook,
  type NoteStore,
  notesFor,
  readLesson,
  readNotebook,
  reflect,
  removeNote,
  runNoteTool,
  siteOf,
} from '../src/lib/notes';
import { panelState, runTool, TOOLS } from '../src/lib/tools';
import { SHOP, testPanel } from './panel';

const textOf = (message: WireMessage): string =>
  typeof message.content === 'string' ? message.content : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');

const say = (text: string): Reply => ({ text, calls: [], cut: false });
const use = (name: string, args: object, id = 'c1'): Reply => ({ text: '', calls: [{ id, name, arguments: JSON.stringify(args) }], cut: false });

/** A notebook with these notes: [text, site]. */
function bookOf(...notes: [string, string?][]): Notebook {
  let book = emptyNotebook();
  for (const [text, site = ''] of notes) {
    const added = addNote(book, text, site, 'user', new Date('2026-12-26T10:00:00Z'));
    if (!('book' in added)) throw new Error(`Could not add ${text}`);
    book = added.book;
  }
  return book;
}

/** The memory as the tools reach it, kept in a variable instead of the browser. */
function storeOf(book: Notebook = emptyNotebook(), site = 'shop.example') {
  const state = { book, saves: 0 };
  const store: NoteStore = {
    book: () => state.book,
    site: () => site,
    save: async (next) => {
      state.book = next;
      state.saves++;
    },
  };
  return { store, state };
}

const LESSON = [
  'Failed: select_items was tried with `.item` and `li.card`, which match nothing on this page.',
  'Worked: `li.product`, the class the list entries really have.',
  'Lesson: On this shop the products are `li.product`; look at page_overview before selecting.',
  'Holds for: this site',
].join('\n');

beforeEach(() => {
  document.body.innerHTML = SHOP;
});

describe('the notebook', () => {
  it('keeps a note as one line, numbered, with where it holds', () => {
    const added = addNote(emptyNotebook(), '  Prices as plain\n numbers,   without the currency. ', 'WWW.Shop.example', 'user', new Date('2026-12-26T10:00:00Z'));
    expect(added).toMatchObject({
      note: { id: 1, text: 'Prices as plain numbers, without the currency.', site: 'shop.example', added: '2026-12-26T10:00:00.000Z', from: 'user' },
      book: { next: 2 },
    });
    expect(siteOf(' www.Shop.example ')).toBe('shop.example');
    expect(siteOf(null)).toBe('');
  });

  it('never gives a number out twice, so that "forget 2" always means the same note', () => {
    let book = bookOf(['one'], ['two'], ['three']);
    book = removeNote(book, 3);
    const added = addNote(book, 'four', '', 'user');
    expect('note' in added && added.note.id).toBe(4);
    expect(book.notes.map((note) => note.id)).toEqual([1, 2]);
  });

  it('does not keep the same thing twice, nothing at all, or more than it may hold', () => {
    const book = bookOf(['Prices as numbers.'], ['The list is li.product', 'shop.example']);
    expect(addNote(book, 'prices as numbers', '', 'user')).toMatchObject({ known: { id: 1 } });
    // What holds everywhere holds on a site too.
    expect(addNote(book, 'Prices as numbers.', 'shop.example', 'user')).toMatchObject({ known: { id: 1 } });
    // The same words about another site are another note.
    expect(addNote(book, 'The list is li.product', 'other.example', 'user')).toHaveProperty('note');
    expect(addNote(book, '   ', '', 'user')).toEqual({ problem: 'empty' });

    let full = emptyNotebook();
    for (let n = 0; n < MAX_NOTES; n++) full = (addNote(full, `note ${n}`, '', 'user') as { book: Notebook }).book;
    expect(addNote(full, 'one too many', '', 'user')).toEqual({ problem: 'full' });
    expect('note' in addNote(emptyNotebook(), 'x'.repeat(1000), '', 'user') && (addNote(emptyNotebook(), 'x'.repeat(1000), '', 'user') as { note: Note }).note.text.length).toBe(
      MAX_NOTE_CHARS,
    );
  });

  it('reads back what was stored, and leaves out what is not a note', () => {
    const stored = JSON.parse(JSON.stringify({ ...bookOf(['one'], ['two', 'shop.example']), learn: false }));
    expect(readNotebook(stored)).toEqual({ ...bookOf(['one'], ['two', 'shop.example']), learn: false });

    expect(readNotebook(undefined)).toEqual(emptyNotebook());
    expect(readNotebook('nonsense')).toEqual(emptyNotebook());
    const odd = readNotebook({ notes: [{ id: 2, text: 'kept' }, { id: 2, text: 'same number' }, { id: 'x', text: 'no number' }, { id: 5, text: '' }, null], next: 1 });
    expect(odd.notes).toEqual([{ id: 2, text: 'kept', site: '', added: '', from: 'user' }]);
    // The next number is past every number in use, whatever was stored.
    expect(odd.next).toBe(3);
    expect(odd.learn).toBe(true);
  });

  it('shows on a site its own notes and those for every page, not those of other sites', () => {
    const { notes } = bookOf(['general, old'], ['for the shop', 'shop.example'], ['for elsewhere', 'other.example'], ['general, new']);
    expect(notesFor(notes, 'www.shop.example').map((note) => note.text)).toEqual(['for the shop', 'general, new', 'general, old']);
    expect(notesFor(notes, '').map((note) => note.text)).toEqual(['general, new', 'general, old']);
  });
});

describe('a copy outside the browser', () => {
  const WHEN = new Date('2026-12-26T10:00:00Z');
  const filled = (): Notebook => {
    let book = emptyNotebook();
    const add = (text: string, site: string, from: Note['from'], day: string) => {
      const added = addNote(book, text, site, from, new Date(day));
      if ('book' in added) book = added.book;
    };
    add('Prices as plain numbers.', '', 'user', '2026-12-01T08:00:00Z');
    add('The rows are li.product.', 'shop.example', 'lesson', '2026-12-02T08:00:00Z');
    add('Dates as YYYY-MM-DD.', '', 'user', '2026-12-03T08:00:00Z');
    return book;
  };

  it('writes Markdown to read: every page first, then site by site', () => {
    expect(notesAsMarkdown(filled().notes, WHEN)).toBe(
      [
        "# SiteJanitor: the assistant's memory",
        '',
        'Saved 2026-12-26. 3 notes.',
        '',
        '## Every page',
        '',
        '- Prices as plain numbers. *(2026-12-01)*',
        '- Dates as YYYY-MM-DD. *(2026-12-03)*',
        '',
        '## shop.example',
        '',
        '- The rows are li.product. *(learned from failed tries, 2026-12-02)*',
        '',
      ].join('\n'),
    );
  });

  it('comes back from a backup as it went in', () => {
    const book = filled();
    const saved = readBackup(notesAsBackup(book.notes, WHEN));
    expect(saved).toEqual(book.notes.map(({ text, site, added, from }) => ({ text, site, added, from })));
    const merged = mergeNotes(emptyNotebook(), saved!);
    expect(merged).toMatchObject({ added: 3, known: 0, full: 0 });
    expect(merged.book.notes).toEqual(book.notes);
  });

  it('adds to what is there and keeps nothing twice', () => {
    const book = filled();
    const mine = addNote(emptyNotebook(), 'prices as plain numbers', '', 'user');
    if (!('book' in mine)) throw new Error('not added');
    const merged = mergeNotes(mine.book, readBackup(notesAsBackup(book.notes, WHEN))!);
    expect(merged).toMatchObject({ added: 2, known: 1, full: 0 });
    expect(merged.book.notes.map((note) => note.id)).toEqual([1, 2, 3]);
    expect(merged.book.notes[0]!.text).toBe('prices as plain numbers');
  });

  it('stops when the memory is full', () => {
    const many = Array.from({ length: MAX_NOTES + 5 }, (_, at) => ({ text: `Note ${at}`, site: '', added: '', from: 'user' as const }));
    const merged = mergeNotes(filled(), many);
    expect(merged.book.notes).toHaveLength(MAX_NOTES);
    expect(merged).toMatchObject({ added: MAX_NOTES - 3, full: 8 });
  });

  it('takes only what is a backup, and only what is a note in it', () => {
    expect(readBackup('not json')).toBeNull();
    expect(readBackup('[]')).toBeNull();
    expect(readBackup('{"notes":[{"text":"x"}]}')).toBeNull();
    expect(readBackup(JSON.stringify({ kind: BACKUP_KIND, notes: 'none' }))).toBeNull();
    const saved = readBackup(
      JSON.stringify({ kind: BACKUP_KIND, notes: [{ text: '  two\nlines ', site: 'WWW.Shop.example', added: 'yesterday', from: 'someone' }, { text: '' }, 7, { text: 'x'.repeat(900) }] }),
    );
    expect(saved).toEqual([
      { text: 'two lines', site: 'shop.example', added: '', from: 'user' },
      { text: expect.any(String), site: '', added: '', from: 'user' },
    ]);
    expect(saved![1]!.text.length).toBe(MAX_NOTE_CHARS);
  });
});

describe('the memory in the instructions', () => {
  it('tells the model how its memory works even while it is empty', () => {
    const text = memoryAsText([], 'shop.example');
    expect(text).toContain(MEMORY_RULES);
    expect(text).toContain('What you remember: nothing yet.');
  });

  it('lists the notes with the numbers they are forgotten by', () => {
    const { notes } = bookOf(['Prices as numbers.'], ['The list is li.product', 'shop.example'], ['Not for here', 'other.example']);
    const text = memoryAsText(notes, 'shop.example');
    expect(text).toContain('- [2] (this site, shop.example) The list is li.product');
    expect(text).toContain('- [1] (every page) Prices as numbers.');
    expect(text).not.toContain('Not for here');
  });

  it('leaves out the oldest notes when they do not all fit, and says so', () => {
    const { notes } = bookOf(...Array.from({ length: 20 }, (_, n): [string] => [`Note number ${n + 1} ${'with some length to it '.repeat(4)}`]));
    const text = memoryAsText(notes, '', 600);
    expect(text).toContain('[20]');
    expect(text).not.toContain('[1] ');
    expect(text).toMatch(/\(\d+ older notes do not fit here\./);
    expect(text.length).toBeLessThan(MEMORY_RULES.length + 600 + 200);
  });
});

describe('the memory tools', () => {
  it('remembers what the user said, for every page or for this site', async () => {
    const { store, state } = storeOf();
    const general = await runNoteTool(store, 'remember', { note: 'The user wants prices as plain numbers.' });
    expect(general).toMatchObject({ failed: false, short: 'Remembered a note', note: { id: 1, site: '' } });
    expect(general.text).toContain('for every page');

    const local = await runNoteTool(store, 'remember', { note: 'The products are li.product.', this_site_only: true });
    expect(local).toMatchObject({ failed: false, note: { id: 2, site: 'shop.example' } });
    expect(state.book.notes.map((note) => note.text)).toEqual(['The user wants prices as plain numbers.', 'The products are li.product.']);
  });

  it('says so instead of saving twice, saving nothing, or saving for a site that is not there', async () => {
    const { store, state } = storeOf(bookOf(['Prices as numbers.']));
    expect(await runNoteTool(store, 'remember', { note: 'prices as numbers' })).toMatchObject({ failed: false, short: 'Already remembered' });
    expect(await runNoteTool(store, 'remember', {})).toMatchObject({ failed: true });
    expect(state.saves).toBe(0);

    const nowhere = storeOf(emptyNotebook(), '');
    expect(await runNoteTool(nowhere.store, 'remember', { note: 'The list is li.product', this_site_only: true })).toMatchObject({ failed: true, short: 'No site to remember it for' });
    expect(nowhere.state.book.notes).toEqual([]);

    let book = emptyNotebook();
    for (let n = 0; n < MAX_NOTES; n++) book = (addNote(book, `note ${n}`, '', 'user') as { book: Notebook }).book;
    expect(await runNoteTool(storeOf(book).store, 'remember', { note: 'one more' })).toMatchObject({ failed: true, short: 'The memory is full' });
  });

  it('forgets a note by its number', async () => {
    const { store, state } = storeOf(bookOf(['one'], ['two'], ['three']));
    expect(await runNoteTool(store, 'forget', { number: 2 })).toMatchObject({ failed: false, text: 'Forgot note [2]: "two".' });
    // A model may write the number as it saw it.
    expect(await runNoteTool(store, 'forget', { number: '[3]' })).toMatchObject({ failed: false });
    expect(state.book.notes.map((note) => note.text)).toEqual(['one']);
    expect(await runNoteTool(store, 'forget', { number: 9 })).toMatchObject({ failed: true, text: expect.stringContaining('The notes are [1].') });
  });

  it('are two tools beside those of the panel', () => {
    expect(NOTE_TOOLS.map((tool) => tool.name)).toEqual(['remember', 'forget']);
    expect(isNoteTool('remember')).toBe(true);
    expect(isNoteTool('select_items')).toBe(false);
    expect(TOOLS.some((tool) => isNoteTool(tool.name))).toBe(false);
  });
});

describe('a lesson from failed tries', () => {
  it('is read out of the form the model was asked for', () => {
    expect(readLesson(LESSON, 'www.shop.example')).toEqual({
      text: 'On this shop the products are `li.product`; look at page_overview before selecting.',
      site: 'shop.example',
      analysis:
        'What failed: select_items was tried with `.item` and `li.card`, which match nothing on this page.\n\nWhat worked: `li.product`, the class the list entries really have.',
    });
  });

  it('copes with what small models make of the form', () => {
    const dressed = '**Failed:** two selectors matched nothing.\n**Worked:** li.product\n**Lesson:** "Check a selector with test_selector\nbefore select_items."\n**Holds for:** Everywhere';
    expect(readLesson(dressed, 'shop.example')).toMatchObject({ text: 'Check a selector with test_selector before select_items.', site: '' });
    // Where it holds is left unsaid: then it is the site it was learned on.
    expect(readLesson('Lesson: The price is in [itemprop=price].', 'shop.example')).toMatchObject({ site: 'shop.example', analysis: '' });
    expect(readLesson('- Lesson: None of the cards has a .cost element; use .price.\n- Holds for: this site', 'shop.example')).toMatchObject({
      text: 'None of the cards has a .cost element; use .price.',
    });
  });

  it('is nothing when the model found none, or did not keep to the form', () => {
    expect(readLesson('Failed: a typo.\nWorked: the same without it.\nLesson: NONE\nHolds for: everywhere', 'shop.example')).toBeNull();
    expect(readLesson('Lesson: None. The failures were slips.', 'shop.example')).toBeNull();
    expect(readLesson('Lesson: NONE (it did not work in the end)', 'shop.example')).toBeNull();
    expect(readLesson('The assistant should remember to always select the body.', 'shop.example')).toBeNull();
    expect(readLesson('', 'shop.example')).toBeNull();
  });

  const WORK: Turn[] = [
    { role: 'user', text: 'get the products', state: 'Selection: nothing is selected yet.' },
    { role: 'assistant', text: '', calls: [{ id: 'a', name: 'select_items', arguments: '{"selector":".item"}' }] },
    { role: 'tool', id: 'a', name: 'select_items', text: '`.item` matches nothing on this page.', failed: true },
    { role: 'assistant', text: '', calls: [{ id: 'b', name: 'select_items', arguments: '{"selector":"li.product"}' }] },
    { role: 'tool', id: 'b', name: 'select_items', text: `Done. The panel now:\n${'A long description of the panel. '.repeat(200)}` },
    { role: 'assistant', text: 'You have the 4 products.', calls: [] },
  ];

  it('asks the model about the work, with what failed marked and long results cut', async () => {
    const asked: WireMessage[][] = [];
    const lesson = await reflect(WORK, {
      ask: async (messages) => {
        asked.push(messages);
        return LESSON;
      },
      window: 8192,
      site: 'shop.example',
      known: bookOf(['Prices as numbers.'], ['Not shown', 'other.example']).notes,
    });
    expect(lesson).toMatchObject({ site: 'shop.example', text: expect.stringContaining('li.product') });

    expect(asked).toHaveLength(1);
    const sent = textOf(asked[0]![1]!);
    expect(sent).toContain('[User]: get the products');
    expect(sent).toContain('[Assistant tool call]: select_items({"selector":".item"})');
    expect(sent).toContain('[Tool error]: `.item` matches nothing on this page.');
    expect(sent).toContain('The work was done on the site shop.example.');
    expect(sent).toContain('- Prices as numbers.');
    expect(sent).not.toContain('Not shown');
    expect(sent).toContain('Lesson: <one sentence');
    // Neither the panel's state nor a whole tool result is sent along.
    expect(sent).not.toContain('nothing is selected yet');
    expect(sent.length).toBeLessThan(3500);
  });

  it('offers nothing that a note already says, and nothing when there is no room to ask', async () => {
    const known = bookOf(['On this shop the products are `li.product`; look at page_overview before selecting.', 'shop.example']).notes;
    expect(await reflect(WORK, { ask: async () => LESSON, window: 8192, site: 'shop.example', known })).toBeNull();

    let asked = 0;
    const none = await reflect(WORK, {
      ask: async () => {
        asked++;
        return LESSON;
      },
      window: 800,
      site: 'shop.example',
      known: [],
    });
    expect(none).toBeNull();
    expect(asked).toBe(0);
  });
});

describe('the assistant with a memory', () => {
  /** A model that answers from a script; a look back at failed tries is answered with `lesson`. */
  function setup(script: (Reply | LlmError)[], { book = emptyNotebook(), lesson = LESSON as string | LlmError, learn = true } = {}) {
    const panel = testPanel();
    const { store, state } = storeOf(book);
    const requests: ChatRequest[] = [];
    const lookBacks: WireMessage[][] = [];
    const events: AgentEvent[] = [];
    const chat = async (request: ChatRequest) => {
      requests.push(request);
      const next = script.shift();
      if (!next) throw new Error('The script ran out');
      if (next instanceof LlmError) throw next;
      return next;
    };
    const deps: AgentDeps = {
      tools: [...TOOLS, ...NOTE_TOOLS],
      chat,
      run: (name, args, budget) => (isNoteTool(name) ? runNoteTool(store, name, args) : runTool(panel, name, args, budget)),
      state: (budget) => panelState(panel, budget),
      remembered: () => memoryAsText(state.book.notes, store.site()),
      ...(learn
        ? {
            reflect: (turns: readonly Turn[], signal?: AbortSignal) =>
              reflect(turns, {
                ask: async (messages) => {
                  lookBacks.push(messages);
                  if (lesson instanceof LlmError) throw lesson;
                  return lesson;
                },
                window: 32768,
                site: store.site(),
                known: state.book.notes,
                signal,
              }),
          }
        : {}),
    };
    const memory = newMemory();
    const turn = (text: string) => runTurn(memory, text, deps, { window: 32768, autoCompact: true, onEvent: (event) => events.push(event) });
    return { panel, memory, state, events, turn, requests, lookBacks };
  }

  it('is told its notes with every request, whichever model it is', async () => {
    const t = setup([say('Hello.')], { book: bookOf(['The user wants prices as plain numbers.'], ['For another site', 'other.example']) });
    await t.turn('hi');
    const system = textOf(t.requests[0]!.messages[0]!);
    expect(system.startsWith(SYSTEM_PROMPT)).toBe(true);
    expect(system).toContain('# Your memory');
    expect(system).toContain('- [1] (every page) The user wants prices as plain numbers.');
    expect(system).not.toContain('For another site');
    expect(t.requests[0]!.tools?.map((tool) => tool.name)).toEqual(expect.arrayContaining(['remember', 'forget', 'select_items']));
  });

  it('saves what the user tells it to remember, and knows it from the next request on', async () => {
    const t = setup([use('remember', { note: 'The user wants prices as plain numbers, without the currency.' }), say('I will remember that.'), say('Yes.')]);
    await t.turn('remember that I want prices as plain numbers, without the currency');
    expect(t.state.book.notes).toMatchObject([{ id: 1, text: 'The user wants prices as plain numbers, without the currency.', site: '', from: 'user' }]);
    expect(textOf(t.requests[0]!.messages[0]!)).toContain('What you remember: nothing yet.');
    expect(textOf(t.requests[1]!.messages[0]!)).toContain('- [1] (every page) The user wants prices as plain numbers, without the currency.');

    // A later conversation, with another model: a new memory of the conversation, the same notes.
    t.memory.history = [];
    await t.turn('do you know how I want prices?');
    expect(textOf(t.requests[2]!.messages[0]!)).toContain('- [1] (every page) The user wants prices as plain numbers, without the currency.');
  });

  it('forgets a note when told to', async () => {
    const t = setup([use('forget', { number: 1 }), say('Forgotten.')], { book: bookOf(['Prices as numbers.']) });
    await t.turn('forget what I said about prices');
    expect(t.state.book.notes).toEqual([]);
    expect(textOf(t.requests[1]!.messages[0]!)).toContain('What you remember: nothing yet.');
  });

  it('looks back when it only worked after several failed tries, and offers what they taught', async () => {
    const t = setup([
      use('select_items', { selector: '.item' }, 'a'),
      use('select_items', { selector: 'li.card' }, 'b'),
      use('select_items', { selector: 'li.product' }, 'c'),
      say('You have the 4 products.'),
    ]);
    await t.turn('get the products');

    expect(t.events.slice(-3).map((event) => event.type)).toEqual(['said', 'reflecting', 'lesson']);
    expect(t.events.at(-1)).toMatchObject({ type: 'lesson', lesson: { site: 'shop.example', text: expect.stringContaining('li.product') } });
    // The model was shown both failures and what worked.
    const sent = textOf(t.lookBacks[0]![1]!);
    expect(sent.match(/\[Tool error\]/g)).toHaveLength(2);
    expect(sent).toContain('select_items({"selector":"li.product"})');
    // Nothing is saved by that: the lesson is the user's to keep.
    expect(t.state.book.notes).toEqual([]);
    expect(t.memory.trouble).toEqual({ turns: [], failed: 0, worked: false });
  });

  it('counts a step that ran without getting there as a failed try', async () => {
    const t = setup([
      use('test_selector', { selector: 'div.item' }, 'a'),
      use('find_on_page', { text: 'no such words anywhere' }, 'b'),
      use('page_overview', {}, 'c'),
      use('select_items', { selector: 'li.product' }, 'd'),
      say('You have the 4 products.'),
    ]);
    await t.turn('get the products');
    // Neither step is an error to the model, which goes on as before.
    const results = t.memory.history.filter((turn) => turn.role === 'tool');
    expect(results.map((turn) => [turn.role === 'tool' && turn.failed, turn.role === 'tool' && turn.missed])).toEqual([
      [undefined, true],
      [undefined, true],
      [undefined, undefined],
      [undefined, undefined],
    ]);
    expect(t.events.at(-1)).toMatchObject({ type: 'lesson' });
    const sent = textOf(t.lookBacks[0]![1]!);
    expect(sent).toContain('[Tool result]: Came up short: `div.item` matches 0 elements.');
    expect(sent.match(/Came up short: /g)).toHaveLength(2);
  });

  it('counts a change that leaves a problem behind as a failed try', async () => {
    const t = setup([
      use('select_items', { selector: 'li.product' }, 'a'),
      use('set_fields', { fields: [{ name: 'price', selector: '.cost' }] }, 'b'),
      use('set_fields', { fields: [{ name: 'price', selector: '.amount' }] }, 'c'),
      use('set_fields', { fields: [{ name: 'price', selector: '.price' }] }, 'd'),
      say('Each product has its price now.'),
    ]);
    await t.turn('get the products with their prices');
    expect(t.memory.history.filter((turn) => turn.role === 'tool').map((turn) => turn.role === 'tool' && turn.missed === true)).toEqual([false, true, true, false]);
    expect(t.events.at(-1)).toMatchObject({ type: 'lesson' });
    expect(textOf(t.lookBacks[0]![1]!)).toContain('PROBLEM: The field "price" is empty in every row');
  });

  it('does not look back after one slip, or when it went right the first time', async () => {
    const t = setup([use('select_items', { selector: '.item' }, 'a'), use('select_items', { selector: 'li.product' }, 'b'), say('Done.'), use('page_overview', {}), say('Done.')]);
    await t.turn('get the products');
    await t.turn('what else is on the page?');
    expect(t.lookBacks).toHaveLength(0);
    expect(t.events.some((event) => event.type === 'reflecting')).toBe(false);
    expect(t.memory.trouble.failed).toBe(0);
  });

  it('does not count a slip in the arguments or a repeated step as a failed try', async () => {
    const t = setup([
      { text: '', calls: [{ id: 'a', name: 'select_items', arguments: '{"selector": ' }], cut: false },
      use('select_items', { selector: 'li.product' }, 'b'),
      use('select_items', { selector: 'li.product' }, 'c'),
      say('Done.'),
    ]);
    await t.turn('get the products');
    expect(t.lookBacks).toHaveLength(0);
  });

  it('keeps counting over "try again", until it works', async () => {
    const t = setup([
      use('select_items', { selector: '.item' }, 'a'),
      say('I could not find the products.'),
      use('select_items', { selector: 'li.card' }, 'b'),
      use('select_items', { selector: 'li.product' }, 'c'),
      say('Now you have the 4 products.'),
    ]);
    await t.turn('get the products');
    // It did not work: nothing to learn yet, and the failure is not forgotten.
    expect(t.lookBacks).toHaveLength(0);
    expect(t.memory.trouble).toMatchObject({ failed: 1, worked: false });

    await t.turn('try again');
    expect(t.events.at(-1)).toMatchObject({ type: 'lesson' });
    const sent = textOf(t.lookBacks[0]![1]!);
    expect(sent).toContain('[User]: get the products');
    expect(sent).toContain('[User]: try again');
    expect(sent.match(/\[Tool error\]/g)).toHaveLength(2);
  });

  it('offers nothing when the model finds no lesson, when looking back fails, or when it is switched off', async () => {
    const failing = (): Reply[] => [use('select_items', { selector: '.item' }, 'a'), use('select_items', { selector: 'li.card' }, 'b'), use('select_items', { selector: 'li.product' }, 'c'), say('Done.')];

    const none = setup(failing(), { lesson: 'Failed: typos.\nWorked: the right class.\nLesson: NONE\nHolds for: everywhere' });
    await none.turn('get the products');
    expect(none.lookBacks).toHaveLength(1);
    expect(none.events.at(-1)).toEqual({ type: 'reflecting' });

    // The work itself succeeded: a model server that fails now must not make it look otherwise.
    const broken = setup(failing(), { lesson: new LlmError('unreachable', 'No answer.') });
    await expect(broken.turn('get the products')).resolves.toBeUndefined();
    expect(broken.events.some((event) => event.type === 'lesson')).toBe(false);

    const off = setup(failing(), { learn: false });
    await off.turn('get the products');
    expect(off.lookBacks).toHaveLength(0);
    expect(off.events.at(-1)).toEqual({ type: 'said', text: 'Done.' });
  });

  it('stops looking back when the user says stop', async () => {
    const t = setup(
      [use('select_items', { selector: '.item' }, 'a'), use('select_items', { selector: 'li.card' }, 'b'), use('select_items', { selector: 'li.product' }, 'c'), say('Done.')],
      { lesson: new LlmError('stopped', 'Stopped.') },
    );
    await expect(t.turn('get the products')).rejects.toMatchObject({ kind: 'stopped' });
    // The answer was given before, and the conversation can go on.
    expect(t.memory.history.at(-1)).toMatchObject({ role: 'assistant', text: 'Done.' });
  });
});

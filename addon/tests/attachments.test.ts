import { describe, expect, it } from 'vitest';
import { newMemory, runTurn, type AgentDeps, type AgentEvent } from '../src/lib/agent';
import {
  type Attachment,
  audioTokens,
  clock,
  describeFiles,
  encodeWav,
  fitInside,
  imageTokens,
  kindOf,
  mixDown,
  refusal,
  toBase64,
  UNKNOWN_SENSES,
} from '../src/lib/attachments';
import { asText, compact, estimateRequest, filesIn } from '../src/lib/compaction';
import { dropFiles, toWire, type Turn } from '../src/lib/conversation';
import { type ChatRequest, detectSenses, LlmError, problemOf, type Reply } from '../src/lib/llm';

const picture: Attachment = { kind: 'image', name: 'shot.png', mime: 'image/png', data: 'AAAA', tokens: 800 };
const memo: Attachment = { kind: 'audio', name: 'memo.m4a', mime: 'audio/wav', data: 'BBBB', tokens: 300, seconds: 12 };

describe('what can be attached', () => {
  it('tells pictures and recordings from everything else', () => {
    expect(kindOf('image/png', 'a.png')).toBe('image');
    expect(kindOf('audio/mpeg', 'a.mp3')).toBe('audio');
    expect(kindOf('', 'Voice Memo.M4A')).toBe('audio');
    expect(kindOf('application/octet-stream', 'scan.JPG')).toBe('image');
    expect(kindOf('video/webm', 'recording.webm')).toBe('audio');
    expect(kindOf('application/pdf', 'report.pdf')).toBeNull();
    expect(kindOf('image/svg+xml', 'logo.svg')).toBeNull();
    expect(kindOf('video/mp4', 'film.mp4')).toBeNull();
    expect(kindOf('', 'notes.txt')).toBeNull();
  });

  it('shrinks a picture to what a model looks at, keeping its shape', () => {
    expect(fitInside(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitInside(4000, 3000)).toEqual({ width: 1568, height: 1176 });
    expect(fitInside(300, 9000, 96)).toEqual({ width: 3, height: 96 });
  });

  it('estimates the room a file takes', () => {
    expect(imageTokens(64, 64)).toBe(85);
    expect(imageTokens(1024, 768)).toBe(1049);
    expect(imageTokens(1568, 1568)).toBe(1600);
    expect(audioTokens(10)).toBe(250);
    expect(audioTokens(0.2)).toBe(25);
    expect(clock(75)).toBe('1:15');
    expect(describeFiles([picture, memo])).toBe('picture "shot.png", recording "memo.m4a" (0:12)');
  });

  it('writes sound as a 16-bit WAV file with one channel', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5, 2]), 16000);
    const view = new DataView(wav.buffer);
    const word = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4));
    expect([word(0), word(8), word(12), word(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(wav.length).toBe(44 + 10);
    expect(view.getUint32(4, true)).toBe(36 + 10);
    expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]).toEqual([1, 1, 16000, 16]);
    expect(view.getUint32(40, true)).toBe(10);
    // Louder than full volume is held at full volume, not wrapped around.
    expect([0, 1, 2, 3, 4].map((at) => view.getInt16(44 + at * 2, true))).toEqual([0, 32767, -32768, 16384, 32767]);
  });

  it('mixes stereo into one channel, and writes bytes as base64', () => {
    expect(Array.from(mixDown([new Float32Array([1, 0, 0.5]), new Float32Array([0, 0, 0.5])]))).toEqual([0.5, 0, 0.5]);
    const mono = new Float32Array([0.25]);
    expect(mixDown([mono])).toBe(mono);
    expect(mixDown([])).toHaveLength(0);
    expect(toBase64(new Uint8Array([72, 105, 33]))).toBe('SGkh');
    expect(atob(toBase64(new Uint8Array(100_000).fill(65)))).toHaveLength(100_000);
  });

  it('turns files away before they are sent, and says why', () => {
    expect(refusal([picture, memo], UNKNOWN_SENSES, 20_000, 'm')).toBeNull();
    expect(refusal([picture], { images: true, audio: false }, 20_000, 'm')).toBeNull();
    expect(refusal([picture], { images: false, audio: true }, 20_000, 'tiny-text')).toContain('tiny-text cannot look at pictures');
    expect(refusal([memo], { images: true, audio: false }, 20_000, 'eyes-only')).toContain('eyes-only cannot listen to recordings');
    expect(refusal([picture, picture, picture, picture, picture], UNKNOWN_SENSES, 1e6, 'm')).toContain('No more than 4 files');
    expect(refusal([{ ...memo, seconds: 400 }, { ...memo, seconds: 300 }], UNKNOWN_SENSES, 1e6, 'm')).toContain('10:00 long at most; these are 11:40');
    expect(refusal([picture, memo], UNKNOWN_SENSES, 1500, 'm')).toContain('more than the model can take in at once');
  });
});

describe('asking the server what a model takes', () => {
  const server = (answers: Record<string, unknown>) =>
    (async (address: string | URL | Request) => {
      const path = new URL(String(address)).pathname;
      return path in answers ? new Response(JSON.stringify(answers[path])) : new Response('not found', { status: 404 });
    }) as typeof fetch;
  const model = { url: 'http://localhost:11434/v1', key: '', model: 'm' };

  it('reads what Ollama and llama.cpp say, and admits when a server says nothing', async () => {
    expect(await detectSenses(model, server({ '/api/show': { capabilities: ['completion', 'vision', 'tools'] } }))).toEqual({ images: true, audio: false });
    expect(await detectSenses(model, server({ '/api/show': { capabilities: ['completion', 'audio'] } }))).toEqual({ images: false, audio: true });
    expect(await detectSenses(model, server({ '/props': { modalities: { vision: false, audio: true } } }))).toEqual({ images: false, audio: true });
    expect(await detectSenses(model, server({ '/props': { default_generation_settings: { n_ctx: 4096 } } }))).toEqual({ images: null, audio: null });
    expect(await detectSenses(model, server({}))).toEqual({ images: null, audio: null });
    expect(await detectSenses(model, (async () => Promise.reject(new Error('down'))) as typeof fetch)).toEqual({ images: null, audio: null });
  });

  it('recognises a server that will not take a picture or a recording', () => {
    for (const reason of [
      'image input is not supported - hint: if this is unexpected, you may need to provide the mmproj',
      'audio input is not supported',
      'Failed to load image or audio file',
      'Model does not support images. Please use a model that does.',
      'this model is missing data required for image input',
      'Invalid content part type: input_audio',
    ]) {
      expect(problemOf(400, JSON.stringify({ error: { message: reason } }), 'x').kind, reason).toBe('no-media');
    }
    expect(problemOf(400, '{"error":"registry.ollama.ai/library/x does not support tools"}', 'x').kind).toBe('no-tools');
    expect(problemOf(400, '{"error":"the request exceeds the available context size"}', 'x').kind).toBe('too-long');
    expect(problemOf(500, '{"error":"out of memory"}', 'x').kind).toBe('rejected');
  });
});

describe('attachments in the conversation', () => {
  it('sends them as parts of the message they came with', () => {
    const wire = toWire([{ role: 'user', text: 'What is marked here?', state: 'STATE', files: [picture, memo] }], { system: 'S', textTools: false });
    expect(wire[1]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: '<panel-state>\nSTATE\n</panel-state>\n\nWhat is marked here?\n\n[Attached to this message: picture "shot.png", recording "memo.m4a" (0:12)]' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
        { type: 'input_audio', input_audio: { data: 'BBBB', format: 'wav' } },
      ],
    });
    // A message without files stays plain text, as before.
    expect(toWire([{ role: 'user', text: 'hi' }], { system: 'S', textTools: false })[1]).toEqual({ role: 'user', content: 'hi' });
  });

  it('keeps them when two user messages are sent as one', () => {
    const wire = toWire(
      [
        { role: 'checkpoint', summary: 'SUM', recent: '' },
        { role: 'user', text: 'look', files: [picture] },
        { role: 'user', text: 'and this' },
      ],
      { system: 'S', textTools: false },
    );
    expect(wire).toHaveLength(2);
    const parts = wire[1]!.content as { type: string; text?: string }[];
    expect(parts.map((part) => part.type)).toEqual(['text', 'text', 'image_url', 'text']);
    expect(parts[0]!.text).toContain('<conversation-checkpoint>');
    expect(parts[3]!.text).toBe('and this');
  });

  it('counts them towards the context window, apart from the text', () => {
    const history: Turn[] = [{ role: 'user', text: 'x'.repeat(400), files: [picture, memo] }, { role: 'assistant', text: 'ok', calls: [] }];
    expect(filesIn(history)).toBe(1100);
    const wire = toWire(history, { system: '', textTools: false });
    // The base64 itself is not counted as text: a picture is not as large as its letters.
    expect(estimateRequest(wire)).toBeLessThan(150);
  });

  it('leaves a line in a summary, since a summary cannot hold the file', async () => {
    const history: Turn[] = [
      { role: 'user', text: 'What is marked?', files: [picture] },
      { role: 'assistant', text: 'The price.', calls: [] },
      { role: 'user', text: 'Get it.' },
      { role: 'assistant', text: 'Done.', calls: [] },
    ];
    expect(asText(history)).toContain('[User]: What is marked?\n[Attached to this message: picture "shot.png"]\n[Assistant]: The price.');
    const done = await compact(history, { window: 8192, ask: async () => '## Objective\n- the price' });
    expect(done!.history).toHaveLength(1);
    expect(filesIn(done!.history)).toBe(0);
  });

  it('takes them out of the conversation, leaving word that they were there', () => {
    const history: Turn[] = [{ role: 'user', text: 'look', files: [picture] }, { role: 'assistant', text: 'ok', calls: [] }, { role: 'user', text: '', files: [memo] }];
    expect(dropFiles(history)).toBe(2);
    expect(history[0]).toEqual({ role: 'user', text: 'look\n[The user attached picture "shot.png", but the model could not take it.]' });
    expect(history[2]).toEqual({ role: 'user', text: '[The user attached recording "memo.m4a" (0:12), but the model could not take it.]' });
    expect(dropFiles(history)).toBe(0);
  });
});

describe('a model that cannot take what was attached', () => {
  const say = (text: string): Reply => ({ text, calls: [], cut: false });
  function setup(script: (Reply | LlmError)[]) {
    const requests: ChatRequest[] = [];
    const events: AgentEvent[] = [];
    const deps: AgentDeps = {
      tools: [],
      chat: async (request) => {
        requests.push(request);
        const next = script.shift();
        if (!next) throw new Error('The script ran out');
        if (next instanceof LlmError) throw next;
        return next;
      },
      run: async () => ({ text: '', short: '', failed: false }),
      state: async () => 'STATE',
    };
    const memory = newMemory();
    const turn = (text: string, files: Attachment[] = []) =>
      runTurn(memory, text, deps, { window: 32768, autoCompact: true, onEvent: (event) => events.push(event), files });
    return { memory, requests, events, turn };
  }
  const hasFiles = (request: ChatRequest) => request.messages.some((message) => Array.isArray(message.content));

  it('fails safely: the files come out, the user is told, and the chat goes on', async () => {
    const t = setup([say('Hello!'), new LlmError('no-media', 'image input is not supported'), say('Still here.')]);
    await t.turn('hi');
    await expect(t.turn('what is this?', [picture])).rejects.toMatchObject({ kind: 'no-media', message: 'image input is not supported' });
    // The message that could not be answered is gone, and nothing with a file is left to trip the next request.
    expect(t.memory.history.map((turn) => turn.role)).toEqual(['user', 'assistant']);
    expect(filesIn(t.memory.history)).toBe(0);
    await t.turn('are you there?');
    expect(hasFiles(t.requests[1]!)).toBe(true);
    expect(hasFiles(t.requests[2]!)).toBe(false);
    expect(t.events.at(-1)).toEqual({ type: 'said', text: 'Still here.' });
  });

  it('treats any refusal of a request with files the same way, and keeps earlier messages readable', async () => {
    const t = setup([say('A tent.'), new LlmError('rejected', 'unexpected server error'), say('Fine.')]);
    await t.turn('what is this?', [picture]);
    await expect(t.turn('and this sound?', [memo])).rejects.toMatchObject({ kind: 'no-media' });
    expect(t.memory.history[0]).toMatchObject({ role: 'user', text: 'what is this?\n[The user attached picture "shot.png", but the model could not take it.]' });
    expect(t.memory.history).toHaveLength(2);
    await t.turn('ok');
    expect(hasFiles(t.requests[2]!)).toBe(false);
  });

  it('leaves other errors alone when nothing is attached', async () => {
    const t = setup([new LlmError('rejected', 'unexpected server error')]);
    await expect(t.turn('hi')).rejects.toMatchObject({ kind: 'rejected' });
    expect(t.memory.history).toHaveLength(1);
  });

  it('sends the files with every step of the work, and counts them', async () => {
    const t = setup([{ text: '', calls: [{ id: 'a', name: 'x', arguments: '{}' }], cut: false }, say('Done.')]);
    await t.turn('do it', [picture]);
    expect(t.requests.map(hasFiles)).toEqual([true, true]);
    const sizes = t.events.filter((event) => event.type === 'size').map((event) => (event as { used: number }).used);
    expect(Math.min(...sizes)).toBeGreaterThan(800);
  });
});

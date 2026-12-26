import { describe, expect, it } from 'vitest';
import {
  chat,
  detectWindow,
  listModels,
  LlmError,
  normalizeLlmAddress,
  problemOf,
  ReplyBuilder,
  streamedData,
  textToolCalls,
  visible,
  whereIs,
} from '../src/lib/llm';

const MODEL = { url: 'http://localhost:11434/v1', key: '', model: 'test' };

/** A server's streamed answer, cut into network chunks at awkward places. */
function streamed(chunks: unknown[], cut = 17): Response {
  const text = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += cut) controller.enqueue(bytes.slice(at, at + cut));
      controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

const delta = (piece: object, finish: string | null = null) => ({ choices: [{ delta: piece, finish_reason: finish }] });

describe('addresses', () => {
  it('turns what people type into the API address', () => {
    expect(normalizeLlmAddress('localhost:11434')).toBe('http://localhost:11434/v1');
    expect(normalizeLlmAddress(' http://localhost:1234/ ')).toBe('http://localhost:1234/v1');
    expect(normalizeLlmAddress('http://localhost:8080/v1/chat/completions')).toBe('http://localhost:8080/v1');
    expect(normalizeLlmAddress('https://box.lan/llm/api')).toBe('https://box.lan/llm/api');
    expect(normalizeLlmAddress('')).toBe('');
  });

  it('tells this computer from the network from the internet', () => {
    expect(whereIs('http://localhost:11434/v1')).toBe('here');
    expect(whereIs('http://127.0.0.1:1234/v1')).toBe('here');
    expect(whereIs('http://[::1]:8080/v1')).toBe('here');
    expect(whereIs('http://192.168.1.20:11434/v1')).toBe('network');
    expect(whereIs('http://100.101.3.4:11434/v1')).toBe('network'); // a VPN address
    expect(whereIs('http://gpu-box:11434/v1')).toBe('network');
    expect(whereIs('https://api.example.com/v1')).toBe('internet');
    expect(whereIs('http://8.8.8.8/v1')).toBe('internet');
  });
});

describe('reading a reply', () => {
  it('hides reasoning and tool calls written as text', () => {
    expect(visible('<think>hmm, a list</think>There are 24 products.')).toBe('There are 24 products.');
    expect(visible('<think>still going')).toBe('');
    expect(visible('Let me look. <tool_call>{"name": "page_overview", "arguments": {}}</tool_call>')).toBe('Let me look.');
  });

  it('finds tool calls a model wrote into its text', () => {
    expect(textToolCalls('I will test it.\n<tool_call>{"name": "test_selector", "arguments": {"selector": "li.product"}}</tool_call>')).toEqual([
      { name: 'test_selector', arguments: '{"selector":"li.product"}' },
    ]);
    // Not closed, because the model stopped there.
    expect(textToolCalls('<tool_call>{"name": "page_overview", "arguments": {}}')).toHaveLength(1);
    // A bare object only counts when it names a real tool.
    expect(textToolCalls('```json\n{"name": "get_rows", "arguments": {"count": 3}}\n```', ['get_rows'])).toEqual([
      { name: 'get_rows', arguments: '{"count":3}' },
    ]);
    expect(textToolCalls('{"name": "Trail Tent", "price": 3}', ['get_rows'])).toEqual([]);
    expect(textToolCalls('{"name": "get_rows", "arguments": {}}')).toEqual([]);
  });

  it('puts streamed text and tool calls together', () => {
    const builder = new ReplyBuilder();
    const seen: string[] = [];
    const on = { text: (soFar: string) => seen.push(soFar) };
    builder.push(delta({ content: 'Looking ' }), on);
    builder.push(delta({ content: 'now.' }), on);
    builder.push(delta({ tool_calls: [{ index: 0, id: 'a1', function: { name: 'test_selector', arguments: '{"sel' } }] }), on);
    builder.push(delta({ tool_calls: [{ index: 0, function: { arguments: 'ector": "li"}' } }] }), on);
    builder.push(delta({ tool_calls: [{ index: 1, id: 'a2', function: { name: 'page_overview', arguments: '' } }] }, 'tool_calls'), on);
    builder.push({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 40 } });
    expect(seen).toEqual(['Looking', 'Looking now.']);
    expect(builder.done()).toEqual({
      text: 'Looking now.',
      calls: [
        { id: 'a1', name: 'test_selector', arguments: '{"selector": "li"}' },
        { id: 'a2', name: 'page_overview', arguments: '{}' },
      ],
      usage: { prompt: 900, completion: 40 },
      cut: false,
    });
  });

  it('copes with servers that number every call 0, and with arguments sent as an object', () => {
    const builder = new ReplyBuilder();
    builder.push(delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'get_rows', arguments: { count: 2 } } }] }));
    builder.push(delta({ tool_calls: [{ index: 0, id: 'y', function: { name: 'page_overview', arguments: '{}' } }] }));
    expect(builder.done().calls.map((call) => [call.name, call.arguments])).toEqual([
      ['get_rows', '{"count":2}'],
      ['page_overview', '{}'],
    ]);
  });

  it('reads a reply that was not streamed, and notices one that ran out of room', () => {
    const builder = new ReplyBuilder();
    builder.push({ choices: [{ message: { content: 'Half an ans' }, finish_reason: 'length' }] });
    expect(builder.done()).toMatchObject({ text: 'Half an ans', calls: [], cut: true });
  });

  it('reports thinking, whichever way the server sends it', () => {
    let thinking = 0;
    const on = { thinking: () => thinking++ };
    const builder = new ReplyBuilder();
    builder.push(delta({ reasoning: 'The user wants prices' }), on);
    builder.push(delta({ content: '<think>or maybe' }), on);
    builder.push(delta({ content: ' not</think>Done.' }), on);
    expect(thinking).toBe(2);
    expect(builder.done().text).toBe('Done.');
  });

  it('reads lines of a stream', () => {
    expect(streamedData('data: {"a":1}')).toEqual({ a: 1 });
    expect(streamedData('data: [DONE]')).toBeNull();
    expect(streamedData(': keep-alive')).toBeUndefined();
    expect(streamedData('')).toBeUndefined();
  });
});

describe('problems', () => {
  it('names the kind of problem', () => {
    const kind = (status: number, body: string) => problemOf(status, body, 'http://localhost:11434').kind;
    expect(kind(403, '')).toBe('refused');
    expect(kind(401, '{"error":"nope"}')).toBe('key');
    expect(kind(400, '{"error":{"message":"registry.ollama.ai/library/gemma3:latest does not support tools"}}')).toBe('no-tools');
    expect(kind(400, '{"error":{"message":"the request exceeds the available context size, try increasing it"}}')).toBe('too-long');
    expect(kind(404, '{"error":{"message":"model \'nope\' not found"}}')).toBe('no-model');
    expect(kind(500, 'boom')).toBe('rejected');
  });
});

describe('talking to a server', () => {
  it('lists models', async () => {
    const fetcher = (async (address: string) => {
      expect(address).toBe('http://localhost:11434/v1/models');
      return Response.json({ object: 'list', data: [{ id: 'qwen:7b' }, { id: 'gemma:2b' }] });
    }) as typeof fetch;
    expect(await listModels(MODEL, fetcher)).toEqual(['qwen:7b', 'gemma:2b']);
  });

  it('says so when nothing answers, and when the add-on is turned away', async () => {
    const down = (async () => {
      throw new TypeError('NetworkError');
    }) as unknown as typeof fetch;
    await expect(listModels(MODEL, down)).rejects.toMatchObject({ kind: 'unreachable' });
    const forbidden = (async () => new Response('', { status: 403 })) as unknown as typeof fetch;
    await expect(listModels(MODEL, forbidden)).rejects.toMatchObject({ kind: 'refused' });
    const web = (async () => new Response('<html>hello</html>')) as unknown as typeof fetch;
    await expect(listModels(MODEL, web)).rejects.toBeInstanceOf(LlmError);
  });

  it('sends the conversation and tools, and reads the streamed reply', async () => {
    let sent: { model: string; stream: boolean; tools?: { function: { name: string } }[]; messages: unknown[] } | undefined;
    const fetcher = (async (address: string, init: RequestInit) => {
      expect(address).toBe('http://localhost:11434/v1/chat/completions');
      sent = JSON.parse(init.body as string);
      return streamed([
        delta({ role: 'assistant', content: 'Found ' }),
        delta({ content: '24 products.' }, 'stop'),
        { choices: [], usage: { prompt_tokens: 1200, completion_tokens: 6 } },
      ]);
    }) as typeof fetch;
    const seen: string[] = [];
    const reply = await chat(
      MODEL,
      { messages: [{ role: 'user', content: 'hi' }], tools: [{ name: 'page_overview', description: 'x', parameters: { type: 'object', properties: {} } }] },
      { text: (soFar) => seen.push(soFar) },
      undefined,
      fetcher,
    );
    expect(reply).toEqual({ text: 'Found 24 products.', calls: [], usage: { prompt: 1200, completion: 6 }, cut: false });
    expect(seen.at(-1)).toBe('Found 24 products.');
    expect(sent?.model).toBe('test');
    expect(sent?.stream).toBe(true);
    expect(sent?.tools?.[0]?.function.name).toBe('page_overview');
  });

  it('stops when told to', async () => {
    const controller = new AbortController();
    const fetcher = ((_address: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })) as unknown as typeof fetch;
    const pending = chat(MODEL, { messages: [], tools: null }, {}, controller.signal, fetcher);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'stopped' });
  });

  it('asks Ollama and llama.cpp how large the window is', async () => {
    const ollama = (async (address: string) =>
      address.endsWith('/api/ps')
        ? Response.json({ models: [{ name: 'test', model: 'test', context_length: 65536 }] })
        : new Response('', { status: 404 })) as typeof fetch;
    expect(await detectWindow(MODEL, ollama)).toBe(65536);

    const notLoaded = (async (address: string) =>
      address.endsWith('/api/ps') ? Response.json({ models: [] }) : new Response('', { status: 404 })) as typeof fetch;
    expect(await detectWindow(MODEL, notLoaded)).toBeNull();

    const llamaCpp = (async (address: string) =>
      address.endsWith('/props') ? Response.json({ default_generation_settings: { n_ctx: 16384 } }) : new Response('', { status: 404 })) as typeof fetch;
    expect(await detectWindow(MODEL, llamaCpp)).toBe(16384);

    const other = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect(await detectWindow(MODEL, other)).toBeNull();
  });
});

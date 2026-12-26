/**
 * Talking to a language model that runs on your own computer.
 *
 * Ollama, LM Studio, llama.cpp and most other local model servers speak the
 * same "OpenAI-style" chat API, so that is the one spoken here:
 * GET <address>/models and POST <address>/chat/completions.
 *
 * Nothing in this file knows about SiteJanitor: it sends messages, and gives
 * back the model's text and the tools it wants to use.
 */

export interface LlmSettings {
  /** The API's address, e.g. http://localhost:11434/v1 */
  url: string;
  /** Most local servers need none. */
  key: string;
  model: string;
  /** The model's context window in tokens. 0 = ask the server, or assume DEFAULT_WINDOW. */
  window: number;
  /** Summarise the conversation by itself before the window is full. */
  autoCompact: boolean;
  /**
   * How much the model thinks before it answers, as it is sent to the server
   * ("none", "low", "high", …). Empty: left to the model.
   */
  thinking: string;
  /** Whether the model's thinking is shown open in the conversation as it comes. */
  showThinking: boolean;
  /**
   * How freely the model picks its words: 0 (always the likeliest, so the same
   * every time) to MAX_TEMPERATURE (varied, and more often wrong). null: not
   * sent, so the model's program uses what it is set to.
   */
  temperature: number | null;
  /**
   * How many steps the assistant takes on one message before it stops and says so
   * (a step: one reply of the model with the tools it uses in it). 0: no limit.
   */
  steps: number;
}

/** The highest temperature the OpenAI-style API takes. */
export const MAX_TEMPERATURE = 2;

/** A temperature as it was stored or typed: within 0 to MAX_TEMPERATURE, in hundredths. null for anything that is no number. */
export function readTemperature(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(Math.min(MAX_TEMPERATURE, Math.max(0, value)) * 100) / 100;
}

/** Assumed when the server does not say and you have not: what most local setups can hold. */
export const DEFAULT_WINDOW = 8192;

/** A tool the model may use, described the way the API wants it. */
export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the arguments. */
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  /** The arguments as the model wrote them: JSON text. */
  arguments: string;
}

/** One piece of a user message: text, a picture or a sound recording. */
export type Part =
  | { type: 'text'; text: string }
  /** `url`: a data: address holding the picture itself. */
  | { type: 'image_url'; image_url: { url: string } }
  /** `data`: the recording as base64. */
  | { type: 'input_audio'; input_audio: { data: string; format: 'wav' | 'mp3' } };

export type WireMessage =
  | { role: 'system'; content: string }
  /** Parts instead of text when pictures or recordings come with the message. */
  | { role: 'user'; content: string | Part[] }
  | {
      role: 'assistant';
      content: string;
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface Usage {
  /** Tokens of everything sent. */
  prompt: number;
  /** Tokens of the reply. */
  completion: number;
}

export interface Reply {
  text: string;
  /** What the model reasoned before it answered, when it did and the server passes it on. Shown to the user, never sent back. */
  thinking?: string;
  calls: ToolCall[];
  /** What the server counted, when it says. */
  usage?: Usage;
  /** True when the reply stopped because it ran out of room. */
  cut: boolean;
}

export interface Listener {
  /** The reply's text so far, each time it grows. */
  text?(soFar: string): void;
  /** The model is reasoning before it answers: its reasoning so far, each time it grows. */
  thinking?(soFar: string): void;
}

export type LlmProblem =
  /** Nothing answers at the address. */
  | 'unreachable'
  /** The server answers but turns the add-on away (Ollama does this to programs it does not know). */
  | 'refused'
  | 'key'
  | 'no-model'
  /** This model cannot be given tools the regular way. */
  | 'no-tools'
  /** The conversation is larger than the model's context window. */
  | 'too-long'
  /** Even summarised, the conversation leaves no room in the window to work in. */
  | 'no-room'
  /** The model or its server cannot take the pictures or recordings that were attached. */
  | 'no-media'
  | 'rejected'
  | 'stopped';

export class LlmError extends Error {
  constructor(
    readonly kind: LlmProblem,
    message: string,
  ) {
    super(message);
  }
}

type Fetcher = typeof fetch;

// ── Addresses ──────────────────────────────────────────────────────────────

/** What people type ("localhost:11434") made into the API's address ("http://localhost:11434/v1"). */
export function normalizeLlmAddress(text: string): string {
  let address = text.trim().replace(/\/+$/, '');
  if (!address) return '';
  if (!/^https?:\/\//i.test(address)) address = `http://${address}`;
  address = address.replace(/\/(chat\/completions|models)$/i, '');
  try {
    const url = new URL(address);
    if (url.pathname === '/' || url.pathname === '') address = `${url.origin}/v1`;
  } catch {
    // Left as typed: connecting will say that it does not work.
  }
  return address;
}

/**
 * Where an address leads: this computer, your own network (home, office, VPN),
 * or the internet. What the assistant sends includes parts of the page you
 * are looking at, so the panel says which of the three it is.
 */
export function whereIs(address: string): 'here' | 'network' | 'internet' {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return 'internet';
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0.0.0.0' || /^127\./.test(host)) {
    return 'here';
  }
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (ip) {
    const a = Number(ip[1]);
    const b = Number(ip[2]);
    const isPrivate =
      a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
    return isPrivate ? 'network' : 'internet';
  }
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) return 'network';
  // A bare machine name, or one of the endings that only exist inside a network.
  if (!host.includes('.') || /\.(local|lan|home|internal|intranet|ts\.net)$/.test(host)) return 'network';
  return 'internet';
}

// ── Requests ───────────────────────────────────────────────────────────────

const headers = (settings: Pick<LlmSettings, 'key'>, body: boolean) => ({
  ...(body ? { 'Content-Type': 'application/json' } : {}),
  ...(settings.key ? { Authorization: `Bearer ${settings.key}` } : {}),
});

/** The reason a server gives for an error, wherever it puts it. */
function reasonIn(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: unknown; message?: unknown };
    const error = parsed.error;
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
      return (error as { message: string }).message;
    }
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    // not JSON
  }
  return body.trim().slice(0, 300);
}

const TOO_LONG = /context (length|size|window)|maximum context|exceeds? (the )?(available |maximum )?context|too many tokens|prompt is too long|n_ctx|input is too long/i;
const NO_TOOLS = /does not support tools|tools? (is|are) not supported|tool (use|calling) is not supported|does not support (function|tool) call/i;

const NO_MEDIA =
  /(image|vision|audio|multimodal|multi-modal)s?( input| inputs| data)? (is |are )?not supported|(does not|doesn't|cannot|can't|unable to) (support|handle|process|accept|load|read|decode) (an? |the )?(image|vision|audio|multimodal|input_audio|image_url)|failed to (load|decode|process|read) (the |an? )?(image|audio)|mmproj|missing data required for image|invalid (image|audio)|unsupported (image|audio|content|media)|unknown (content|part) type|image_url|input_audio/i;

/** Turn a failed answer into the kind of problem it is. */
export function problemOf(status: number, body: string, address: string): LlmError {
  const reason = reasonIn(body);
  if (status === 401) return new LlmError('key', 'The model server wants an API key, or did not accept this one.');
  if (status === 403) {
    return new LlmError('refused', `${address} turned the add-on away (403)${reason ? `: ${reason}` : '.'}`);
  }
  if (NO_TOOLS.test(reason)) return new LlmError('no-tools', reason);
  if (TOO_LONG.test(reason)) return new LlmError('too-long', reason);
  if (NO_MEDIA.test(reason)) return new LlmError('no-media', reason);
  if (status === 404 || /model .*not found|no such model|unknown model/i.test(reason)) {
    return new LlmError('no-model', reason || `${address} does not know that model, or is not a model server.`);
  }
  return new LlmError('rejected', reason || `The model server answered with an error (${status}).`);
}

async function request(fetcher: Fetcher, address: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(address, { ...init, credentials: 'omit' });
  } catch (error) {
    if (init.signal?.aborted && (error as { name?: string } | null)?.name !== 'TimeoutError') {
      throw new LlmError('stopped', 'Stopped.');
    }
    throw new LlmError('unreachable', `No answer from ${new URL(address).origin}. Is the model server running, and is the address right?`);
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw problemOf(response.status, body, new URL(address).origin);
  }
  return response;
}

const soon = (ms: number) => AbortSignal.timeout(ms);

/** The names of the models the server offers. */
export async function listModels(settings: Pick<LlmSettings, 'url' | 'key'>, fetcher: Fetcher = fetch): Promise<string[]> {
  const response = await request(fetcher, `${settings.url}/models`, { headers: headers(settings, false), signal: soon(8000) });
  let body: { data?: { id?: unknown }[] } | null = null;
  try {
    body = (await response.json()) as { data?: { id?: unknown }[] };
  } catch {
    // handled below
  }
  if (!body || !Array.isArray(body.data)) {
    throw new LlmError('rejected', `${new URL(settings.url).origin} answered, but not like a model server. Check the address.`);
  }
  return body.data.map((model) => model.id).filter((id): id is string => typeof id === 'string' && id !== '');
}

/**
 * How large the model's context window really is, when the server tells.
 * Ollama and llama.cpp do, each in its own way; null for any other server.
 */
export async function detectWindow(settings: Pick<LlmSettings, 'url' | 'key' | 'model'>, fetcher: Fetcher = fetch): Promise<number | null> {
  let origin: string;
  try {
    origin = new URL(settings.url).origin;
  } catch {
    return null;
  }
  const get = async (path: string): Promise<unknown> => {
    try {
      const response = await fetcher(origin + path, { headers: headers(settings, false), credentials: 'omit', signal: soon(3000) });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  };
  const positive = (value: unknown) => (typeof value === 'number' && value > 0 ? value : null);

  // Ollama: the models it has loaded, each with the window it was loaded with.
  const loaded = (await get('/api/ps')) as { models?: { name?: string; model?: string; context_length?: number }[] } | null;
  const mine = loaded?.models?.find((model) => model.model === settings.model || model.name === settings.model);
  if (positive(mine?.context_length)) return mine!.context_length!;
  if (loaded?.models) return null; // It is Ollama, and the model is not loaded (yet).

  // llama.cpp: one model, one window.
  const props = (await get('/props')) as { default_generation_settings?: { n_ctx?: number } } | null;
  return positive(props?.default_generation_settings?.n_ctx);
}

/**
 * Whether the model can look at pictures and listen to recordings, when the
 * server tells. Ollama lists each model's capabilities, llama.cpp those of the
 * one model it runs; null for what any other server leaves unsaid.
 */
export async function detectSenses(
  settings: Pick<LlmSettings, 'url' | 'key' | 'model'>,
  fetcher: Fetcher = fetch,
): Promise<{ images: boolean | null; audio: boolean | null }> {
  const unknown = { images: null, audio: null };
  let origin: string;
  try {
    origin = new URL(settings.url).origin;
  } catch {
    return unknown;
  }
  const ask = async (path: string, body?: unknown): Promise<unknown> => {
    try {
      const response = await fetcher(origin + path, {
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        headers: headers(settings, Boolean(body)),
        credentials: 'omit',
        signal: soon(4000),
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  };

  const shown = (await ask('/api/show', { model: settings.model })) as { capabilities?: unknown } | null;
  if (Array.isArray(shown?.capabilities)) {
    const can = shown.capabilities as unknown[];
    return { images: can.includes('vision'), audio: can.includes('audio') };
  }
  const props = (await ask('/props')) as { modalities?: { vision?: unknown; audio?: unknown } } | null;
  if (props?.modalities && typeof props.modalities === 'object') {
    return { images: props.modalities.vision === true, audio: props.modalities.audio === true };
  }
  return unknown;
}

// ── Thinking ───────────────────────────────────────────────────────────────

/** One amount of thinking a model can be asked for. */
export interface ThinkingLevel {
  /** What is sent to the server. */
  value: string;
  /** What the panel calls it. */
  label: string;
}

/** What is known about a model's thinking. */
export interface Thinking {
  /** Whether the model can think at all. null: the server does not say. */
  can: boolean | null;
  /** The amounts to choose from, least first. */
  levels: ThinkingLevel[];
  /** The label of what the model does when it is not told, when the server says. */
  usual: string;
}

const OFF: ThinkingLevel = { value: 'none', label: 'Off' };

/** Offered when the server does not say what the model takes: the amounts the OpenAI-style API names. */
export const USUAL_LEVELS: ThinkingLevel[] = [OFF, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }];

export const UNKNOWN_THINKING: Thinking = { can: null, levels: USUAL_LEVELS, usual: '' };

const LEVEL_NAMES: Record<string, string> = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Maximum', ultra: 'Maximum' };

/** One of the values Ollama lists for a model, as an amount to choose. */
function levelOf(value: unknown): ThinkingLevel | null {
  if (value === false || value === 'off' || value === 'none') return OFF;
  // A model that only thinks or does not: any amount switches it on.
  if (value === true) return { value: 'medium', label: 'On' };
  if (typeof value !== 'string' || !value) return null;
  return { value, label: LEVEL_NAMES[value] ?? value.charAt(0).toUpperCase() + value.slice(1) };
}

/**
 * What Ollama says about a model (the answer of /api/show) as the amounts of
 * thinking to choose from. Null when it says nothing about thinking.
 */
export function thinkingOf(shown: unknown): Thinking | null {
  const { thinking, capabilities } = (shown ?? {}) as { thinking?: { values?: unknown; default?: unknown }; capabilities?: unknown };
  if (thinking && Array.isArray(thinking.values)) {
    const levels: ThinkingLevel[] = [];
    for (const value of thinking.values) {
      const level = levelOf(value);
      if (level && !levels.some((one) => one.value === level.value)) levels.push(level);
    }
    const can = levels.some((level) => level !== OFF);
    return { can, levels: can ? levels : [], usual: can ? (levelOf(thinking.default)?.label ?? '') : '' };
  }
  // An older Ollama: it says whether the model thinks, not how much.
  if (Array.isArray(capabilities)) return capabilities.includes('thinking') ? { ...UNKNOWN_THINKING, can: true } : { can: false, levels: [], usual: '' };
  return null;
}

/**
 * How much a model can be made to think, when the server tells. Ollama lists
 * each model's amounts; for any other server the usual ones are offered.
 */
export async function detectThinking(settings: Pick<LlmSettings, 'url' | 'key' | 'model'>, fetcher: Fetcher = fetch): Promise<Thinking> {
  try {
    const response = await fetcher(`${new URL(settings.url).origin}/api/show`, {
      method: 'POST',
      body: JSON.stringify({ model: settings.model }),
      headers: headers(settings, true),
      credentials: 'omit',
      signal: soon(4000),
    });
    return (response.ok ? thinkingOf(await response.json()) : null) ?? UNKNOWN_THINKING;
  } catch {
    return UNKNOWN_THINKING;
  }
}

/** A server's way of saying that it does not take the amount of thinking it was sent. */
const NO_EFFORT = /reasoning|think|effort/i;

/** True for an error that sending no amount of thinking may cure. */
export const refusesThinking = (error: unknown) => error instanceof LlmError && error.kind === 'rejected' && NO_EFFORT.test(error.message);

// ── Reading a reply ────────────────────────────────────────────────────────

/** A tool call written out as text, for models that cannot be given tools the regular way. */
export const callAsText = (name: string, args: string) => `<tool_call>{"name": ${JSON.stringify(name)}, "arguments": ${args || '{}'}}</tool_call>`;

/**
 * What to show of a reply: without the model's private reasoning
 * (<think>…</think>) and without tool calls written as text.
 */
export function visible(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
    .replace(/<tool_call>[\s\S]*$/i, '')
    .trim();
}

/** The reasoning a model wrote into its text, between <think> and </think>. */
export function thoughtsIn(raw: string): string {
  return [...raw.matchAll(/<think>([\s\S]*?)(?:<\/think>|$)/gi)]
    .map((found) => (found[1] ?? '').trim())
    .filter(Boolean)
    .join('\n\n');
}

function callFrom(json: string, names: readonly string[] | null): Omit<ToolCall, 'id'> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const { name, arguments: args, parameters } = parsed as { name?: unknown; arguments?: unknown; parameters?: unknown };
  if (typeof name !== 'string' || !name || (names && !names.includes(name))) return null;
  const given = args ?? parameters ?? {};
  return { name, arguments: typeof given === 'string' ? given : JSON.stringify(given) };
}

/**
 * Tool calls a model wrote into its text: <tool_call>{"name": …, "arguments": …}</tool_call>.
 * With `names`, a reply that is nothing but such an object (bare, or in a code
 * fence) counts too, as long as it names one of those tools.
 */
export function textToolCalls(raw: string, names: readonly string[] | null = null): Omit<ToolCall, 'id'>[] {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '');
  const calls: Omit<ToolCall, 'id'>[] = [];
  const tagged = /<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>|$)/gi;
  for (let found = tagged.exec(text); found; found = tagged.exec(text)) {
    const call = callFrom(found[1] ?? '', null);
    if (call) calls.push(call);
  }
  if (calls.length || !names) return calls;
  const bare = /^\s*(?:```(?:json)?\s*)?(\{[\s\S]*\})\s*(?:```)?\s*$/.exec(text);
  const call = bare ? callFrom(bare[1] ?? '', names) : null;
  return call ? [call] : [];
}

interface Piece {
  content?: unknown;
  reasoning?: unknown;
  reasoning_content?: unknown;
  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: unknown } }[];
}

interface Chunk {
  error?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  choices?: { delta?: Piece; message?: Piece; finish_reason?: string | null }[];
}

/**
 * Puts a reply together from the pieces a server streams (or from the one
 * piece it sends when it does not stream).
 */
export class ReplyBuilder {
  private raw = '';
  /** Reasoning the server sends apart from the text. */
  private reasoned = '';
  private readonly calls: { id: string; name: string; args: string }[] = [];
  /** Where the call a server numbers `index` is kept in `calls`. */
  private readonly slots = new Map<number, number>();
  private usage: Usage | undefined;
  private finish = '';

  push(data: unknown, on: Listener = {}): void {
    const chunk = data as Chunk;
    if (chunk.error) throw problemOf(400, JSON.stringify({ error: chunk.error }), 'The model server');
    if (chunk.usage) {
      this.usage = { prompt: chunk.usage.prompt_tokens ?? 0, completion: chunk.usage.completion_tokens ?? 0 };
    }
    const choice = chunk.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) this.finish = choice.finish_reason;
    const piece = choice.delta ?? choice.message;
    if (!piece) return;

    // Ollama calls it `reasoning`, llama.cpp and LM Studio `reasoning_content`.
    const reasoned = [piece.reasoning, piece.reasoning_content].find((part): part is string => typeof part === 'string' && part !== '');
    if (reasoned) {
      this.reasoned += reasoned;
      on.thinking?.(this.thinking());
    }
    if (typeof piece.content === 'string' && piece.content) {
      this.raw += piece.content;
      if (/<think>(?![\s\S]*<\/think>)/i.test(this.raw)) on.thinking?.(this.thinking());
      else on.text?.(visible(this.raw));
    }
    for (const part of piece.tool_calls ?? []) {
      const name = part.function?.name ?? '';
      const given = part.function?.arguments;
      const args = typeof given === 'string' ? given : given === undefined || given === null ? '' : JSON.stringify(given);
      const index = typeof part.index === 'number' ? part.index : this.calls.length;
      const open = this.calls[this.slots.get(index) ?? -1];
      // Some servers number every call 0: a new name or id on a finished call starts the next one.
      const next = open && ((name && open.name && part.id && part.id !== open.id) || (name && open.name && !part.id && open.args));
      if (!open || next) {
        this.slots.set(index, this.calls.length);
        this.calls.push({ id: part.id ?? '', name, args });
      } else {
        open.id ||= part.id ?? '';
        open.name += name;
        open.args += args;
      }
    }
  }

  /** The model's reasoning so far, whichever way it came: in a field of its own, or in the text. */
  private thinking(): string {
    return [this.reasoned.trim(), thoughtsIn(this.raw)].filter(Boolean).join('\n\n');
  }

  /** `names`: the tools on offer, when the model was told to write its calls as text. */
  done(names: readonly string[] | null = null): Reply {
    const native = this.calls.filter((call) => call.name);
    const calls = native.length
      ? native.map((call) => ({ name: call.name, arguments: call.args || '{}' }))
      : textToolCalls(this.raw, names);
    // A reply that is one bare tool call has no text of its own.
    const bare = !native.length && calls.length > 0 && !/<tool_call>/i.test(this.raw);
    const thinking = this.thinking();
    return {
      text: bare ? '' : visible(this.raw),
      ...(thinking ? { thinking } : {}),
      calls: calls.map((call, at) => ({ id: native[at]?.id || `call_${at + 1}`, ...call })),
      ...(this.usage ? { usage: this.usage } : {}),
      cut: this.finish === 'length',
    };
  }
}

/** One line of a streamed answer: its JSON, null for the end marker, undefined for anything else. */
export function streamedData(line: string): unknown {
  if (!line.startsWith('data:')) return undefined;
  const data = line.slice(5).trim();
  if (data === '[DONE]') return null;
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

export interface ChatRequest {
  messages: WireMessage[];
  /** null: the model gets no tools (or was told about them in the text). */
  tools: ToolSpec[] | null;
  /** The tools on offer when calls are written as text. */
  textTools?: readonly string[] | null;
  maxTokens?: number;
  /** How much the model should think before it answers: one of its `ThinkingLevel` values. Left out: as the model does by itself. */
  effort?: string;
  /** Left out: as the model's program is set. */
  temperature?: number;
}

/** Send a conversation and read the model's reply as it arrives. */
export async function chat(
  settings: Pick<LlmSettings, 'url' | 'key' | 'model'>,
  { messages, tools, textTools = null, maxTokens, effort, temperature }: ChatRequest,
  on: Listener = {},
  signal?: AbortSignal,
  fetcher: Fetcher = fetch,
): Promise<Reply> {
  const body = {
    model: settings.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(tools?.length ? { tools: tools.map((tool) => ({ type: 'function', function: tool })) } : {}),
    ...(maxTokens ? { max_tokens: maxTokens } : {}),
    // The OpenAI-style name for it, which Ollama reads. A server that does not know it ignores it, or says so (refusesThinking).
    ...(effort ? { reasoning_effort: effort } : {}),
    ...(temperature === undefined ? {} : { temperature }),
  };
  const response = await request(fetcher, `${settings.url}/chat/completions`, {
    method: 'POST',
    headers: headers(settings, true),
    body: JSON.stringify(body),
    signal,
  });

  const builder = new ReplyBuilder();
  try {
    if (!(response.headers.get('content-type') ?? '').includes('event-stream') || !response.body) {
      builder.push(await response.json(), on);
      return builder.done(textTools);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? '\n' : decoder.decode(value, { stream: true });
      for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
        const data = streamedData(buffer.slice(0, end).trim());
        buffer = buffer.slice(end + 1);
        if (data) builder.push(data, on);
      }
      if (done) break;
    }
  } catch (error) {
    if (error instanceof LlmError) throw error;
    if (signal?.aborted) throw new LlmError('stopped', 'Stopped.');
    throw new LlmError('unreachable', 'The model server stopped answering in the middle of its reply.');
  }
  return builder.done(textTools);
}

/**
 * OpenCode mode: a model that runs in OpenCode on the same computer uses this
 * browser through the add-on.
 *
 *   Ollama <-> OpenCode + its plugin <-> WebSocket (127.0.0.1) <-> add-on <-> web page
 *
 * OpenCode's plugin listens; the add-on's background script connects to it,
 * says who it is, and from then on carries out what it is sent and answers.
 * The model in OpenCode makes every decision. In this mode the add-on asks no
 * model anything, and asks the user nothing either: OpenCode does the asking.
 *
 * This file holds what both ends agree on (the messages, the settings, the
 * error codes), with nothing of the browser in it. The connection is in
 * opencode-link.ts, what is carried out in opencode-actions.ts. The same
 * messages are written down for the other end in docs/opencode-bridge.md.
 */

/** The version of the messages below. Sent in the first message. */
export const PROTOCOL = 1;

/** Only this computer, never the network. Not a setting on purpose. */
export const HOST = '127.0.0.1';
export const DEFAULT_PORT = 8765;

/** Where the settings are kept (storage.local), and what the connection is doing (storage.session). */
export const SETTINGS_KEY = 'opencode';
export const STATUS_KEY = 'opencodeStatus';

export interface OpenCodeSettings {
  on: boolean;
  port: number;
  /** The secret both ends know. Never part of an address, never logged. */
  token: string;
}

export const DEFAULT_SETTINGS: OpenCodeSettings = { on: false, port: DEFAULT_PORT, token: '' };

/** Ports a program may listen on without special rights. */
export const validPort = (port: unknown): port is number => typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535;

/** The settings as they were stored; what the add-on comes with for anything that is none. */
export function readSettings(stored: unknown): OpenCodeSettings {
  const given = (stored ?? {}) as Partial<OpenCodeSettings>;
  return {
    on: given.on === true,
    port: validPort(given.port) ? given.port : DEFAULT_PORT,
    token: typeof given.token === 'string' ? given.token.trim() : '',
  };
}

export const sameSettings = (a: OpenCodeSettings, b: OpenCodeSettings) => a.on === b.on && a.port === b.port && a.token === b.token;

/** Where the add-on connects to. The token is not in it. */
export const addressOf = (port: number) => `ws://${HOST}:${port}/`;

/** A new random token: 32 bytes, written with letters, digits, - and _. */
export function newToken(fill: (bytes: Uint8Array<ArrayBuffer>) => unknown = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  fill(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ── What the connection is doing ───────────────────────────────────────────

export type LinkState =
  /** OpenCode mode is switched off. */
  | 'off'
  /** Switched on, but there is no token to say hello with. */
  | 'no-token'
  /** The first try since it was switched on. */
  | 'connecting'
  | 'connected'
  /** Nothing listens, or the line dropped: it is tried again. */
  | 'disconnected'
  /** OpenCode turned the token down. */
  | 'wrong-token';

export interface LinkStatus {
  state: LinkState;
  /** More about it, in words for the user. */
  detail?: string;
  /** When it came to be so (milliseconds since 1970). */
  at: number;
}

/** How a status reads on the Settings tab. */
export function statusText(status: LinkStatus | null, port: number): { text: string; good: boolean; bad: boolean } {
  switch (status?.state) {
    case 'connected':
      return { text: 'Connected to OpenCode.', good: true, bad: false };
    case 'connecting':
      return { text: `Connecting to OpenCode on port ${port}…`, good: false, bad: false };
    case 'wrong-token':
      return { text: `Wrong token: OpenCode turned it down. ${status.detail ?? 'Both sides must hold the same one.'}`, good: false, bad: true };
    case 'no-token':
      return { text: 'No token yet: it is not connected until there is one.', good: false, bad: true };
    case 'disconnected':
      return { text: `Not connected: ${status.detail ?? `nothing answers on port ${port}`}. Trying again by itself.`, good: false, bad: true };
    default:
      return { text: 'Switched off.', good: false, bad: false };
  }
}

/** How long to wait before try number `attempt` (from 1): 1 s at first, doubling, 30 s at most. */
export const retryDelay = (attempt: number) => Math.min(30_000, 1000 * 2 ** Math.max(0, Math.min(10, attempt - 1)));

/** How often the add-on says it is still there: within what Chrome allows a background script to sit idle. */
export const KEEPALIVE_MS = 20_000;
/** How long the answer to hello is waited for. */
export const WELCOME_MS = 10_000;
/** How long a request may take, unless it says otherwise; and the least and most it may ask for. */
export const REQUEST_MS = 30_000;
export const REQUEST_MS_MIN = 1000;
export const REQUEST_MS_MAX = 120_000;

/** The code a server closes the line with when the token is wrong. A `rejected` message says the same. */
export const CLOSE_WRONG_TOKEN = 4401;

// ── The messages ───────────────────────────────────────────────────────────

export const ERROR_CODES = [
  /** The request makes no sense: an action that does not exist, an argument that is missing or of the wrong kind. */
  'BAD_REQUEST',
  /** Not an address that may be opened: only http and https are. */
  'BAD_URL',
  /** No such tab among the ones OpenCode opened: it was closed, or it is one of the user's own. */
  'NO_TAB',
  /** The add-on may not see this site: "On every site, automatically" is not switched on. */
  'NO_ACCESS',
  /** The page cannot be reached: it did not load, or it is no web page (a PDF, a page of the browser). */
  'UNREACHABLE',
  /** A check for robots is in the way. The user has to deal with it in the browser. */
  'NEEDS_USER',
  /** The element's id no longer holds: the page changed. List the elements again. */
  'STALE_ELEMENT',
  /** Not a valid CSS selector. */
  'BAD_SELECTOR',
  /** Something the add-on does for nobody: typing a password. */
  'FORBIDDEN',
  /** The code threw, or could not be read as JavaScript. */
  'JS_ERROR',
  /** The page does not let added code run (its Content-Security-Policy). */
  'BLOCKED',
  /** No picture could be taken. */
  'NO_PICTURE',
  /** It took longer than the request allowed. */
  'TIMEOUT',
  /** It was cancelled, or the line dropped. */
  'CANCELLED',
  /** Anything else. */
  'FAILED',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Something that went wrong while carrying out a request, as the other end is told it. */
export class ActionError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type BrowserName = 'firefox' | 'chrome';

/** What the add-on sends. */
export type FromAddon =
  | { type: 'hello'; version: number; token: string; browser: BrowserName }
  /** Every 20 seconds: keeps the line, and Chrome's background script, alive. Needs no answer. */
  | { type: 'ping' }
  | { type: 'pong' }
  | { type: 'response'; id: string | number; ok: true; result: unknown }
  | { type: 'response'; id: string | number; ok: false; error: { code: ErrorCode; message: string } };

/** What the add-on is sent. */
export type ToAddon =
  /** The answer to hello: the token is right. Requests may follow. */
  | { type: 'welcome' }
  /** The answer to hello when it is not: `code` BAD_TOKEN for a wrong token. The line is closed after it. */
  | { type: 'rejected'; code: string; message: string }
  | { type: 'request'; id: string | number; action: string; args: Record<string, unknown>; timeoutMs?: number }
  /** Stop working on a request. It is answered with CANCELLED. */
  | { type: 'cancel'; id: string | number }
  | { type: 'ping' }
  | { type: 'pong' };

const isId = (value: unknown): value is string | number => (typeof value === 'string' && value !== '') || (typeof value === 'number' && Number.isFinite(value));

/**
 * A message as it came over the line. Null for what is none of the above;
 * `{ bad: id }` for a request that has an id but makes no sense, so that it
 * can be answered.
 */
export function readMessage(text: unknown): ToAddon | { bad: string | number; why: string } | null {
  if (typeof text !== 'string') return null;
  let given: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    given = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (given.type) {
    case 'welcome':
    case 'ping':
    case 'pong':
      return { type: given.type };
    case 'rejected':
      return { type: 'rejected', code: typeof given.code === 'string' ? given.code : '', message: typeof given.message === 'string' ? given.message : '' };
    case 'cancel':
      return isId(given.id) ? { type: 'cancel', id: given.id } : null;
    case 'request': {
      if (!isId(given.id)) return null;
      if (typeof given.action !== 'string' || !given.action) return { bad: given.id, why: 'The request names no action.' };
      const args = given.args ?? {};
      if (typeof args !== 'object' || Array.isArray(args)) return { bad: given.id, why: 'args must be an object.' };
      const timeoutMs = typeof given.timeoutMs === 'number' && Number.isFinite(given.timeoutMs) ? given.timeoutMs : undefined;
      return { type: 'request', id: given.id, action: given.action, args: args as Record<string, unknown>, ...(timeoutMs !== undefined ? { timeoutMs } : {}) };
    }
    default:
      return null;
  }
}

/** What went wrong, as the other end is told it. */
export function errorOf(error: unknown): { code: ErrorCode; message: string } {
  if (error instanceof ActionError) return { code: error.code, message: error.message };
  return { code: 'FAILED', message: error instanceof Error && error.message ? error.message : 'Something went wrong in the add-on.' };
}

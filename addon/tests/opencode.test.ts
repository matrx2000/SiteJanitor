import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ActionError,
  CLOSE_WRONG_TOKEN,
  DEFAULT_SETTINGS,
  errorOf,
  KEEPALIVE_MS,
  type LinkStatus,
  newToken,
  type OpenCodeSettings,
  readMessage,
  readSettings,
  REQUEST_MS,
  retryDelay,
  statusText,
  validPort,
  WELCOME_MS,
} from '../src/lib/opencode';
import { timeNeeded } from '../src/lib/opencode-actions';
import { createLink, type LinkDeps, type SocketLike } from '../src/lib/opencode-link';

describe('the settings of OpenCode mode', () => {
  it('is off as the add-on comes, on the usual port, without a token', () => {
    expect(readSettings(undefined)).toEqual({ on: false, port: 8765, token: '' });
    expect(DEFAULT_SETTINGS.on).toBe(false);
  });

  it('takes what was stored, and falls back for what makes no sense', () => {
    expect(readSettings({ on: true, port: 9000, token: ' abc ' })).toEqual({ on: true, port: 9000, token: 'abc' });
    expect(readSettings({ on: 'yes', port: 80, token: 7 })).toEqual({ on: false, port: 8765, token: '' });
    expect(readSettings({ on: true, port: 70000 }).port).toBe(8765);
  });

  it('knows a port a program may listen on', () => {
    expect(validPort(8765)).toBe(true);
    expect(validPort(1023)).toBe(false);
    expect(validPort(65536)).toBe(false);
    expect(validPort(8765.5)).toBe(false);
    expect(validPort('8765')).toBe(false);
  });

  it('makes a token that is long, random and safe to paste', () => {
    const a = newToken();
    const b = newToken();
    expect(a).toMatch(/^[\w-]{43}$/);
    expect(a).not.toBe(b);
    expect(newToken((bytes) => bytes.fill(255))).toBe('_'.repeat(42) + '8');
  });

  it('waits 1 second at first and 30 at most between tries', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it('says what the connection is doing in words', () => {
    expect(statusText(null, 8765).text).toBe('Switched off.');
    expect(statusText({ state: 'connected', at: 0 }, 8765)).toMatchObject({ good: true, bad: false });
    expect(statusText({ state: 'wrong-token', at: 0 }, 8765)).toMatchObject({ good: false, bad: true });
    expect(statusText({ state: 'disconnected', at: 0 }, 9001).text).toContain('port 9001');
  });
});

describe('reading what comes over the line', () => {
  it('reads the messages it knows', () => {
    expect(readMessage('{"type":"welcome"}')).toEqual({ type: 'welcome' });
    expect(readMessage('{"type":"rejected","code":"BAD_TOKEN","message":"no"}')).toEqual({ type: 'rejected', code: 'BAD_TOKEN', message: 'no' });
    expect(readMessage('{"type":"cancel","id":"42"}')).toEqual({ type: 'cancel', id: '42' });
    expect(readMessage('{"type":"request","id":"42","action":"read","args":{"tabId":7}}')).toEqual({ type: 'request', id: '42', action: 'read', args: { tabId: 7 } });
    expect(readMessage('{"type":"request","id":7,"action":"tabs","timeoutMs":5000}')).toEqual({ type: 'request', id: 7, action: 'tabs', args: {}, timeoutMs: 5000 });
  });

  it('turns down what is none of them', () => {
    for (const text of ['', 'hello', '[]', 'null', '{"type":"nonsense"}', '{"type":"request","action":"read"}', '{"type":"cancel"}']) expect(readMessage(text)).toBeNull();
    expect(readMessage(new ArrayBuffer(4))).toBeNull();
  });

  it('gives back the id of a request that makes no sense, so that it can be answered', () => {
    expect(readMessage('{"type":"request","id":"1"}')).toEqual({ bad: '1', why: 'The request names no action.' });
    expect(readMessage('{"type":"request","id":"1","action":"read","args":[1]}')).toMatchObject({ bad: '1' });
  });

  it('tells the other end what went wrong', () => {
    expect(errorOf(new ActionError('NO_TAB', 'gone'))).toEqual({ code: 'NO_TAB', message: 'gone' });
    expect(errorOf(new Error('boom'))).toEqual({ code: 'FAILED', message: 'boom' });
    expect(errorOf('x').code).toBe('FAILED');
  });
});

/** A socket for tests: what was sent is kept, and the test plays the other end. */
class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  closed = false;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  constructor(readonly address: string) {}
  send(text: string) {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  close() {
    this.closed = true;
  }
  /** The other end took the connection. */
  open() {
    this.onopen?.({});
  }
  /** The other end says something. */
  say(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** The line is gone. */
  drop(code = 1006, reason = '') {
    this.onclose?.({ code, reason });
  }
  responses() {
    return this.sent.filter((message) => message.type === 'response');
  }
}

const ON: OpenCodeSettings = { on: true, port: 8765, token: 'secret' };

function rig(run: LinkDeps['run'] = async () => ({ fine: true }), needs?: LinkDeps['needs']) {
  const sockets: FakeSocket[] = [];
  const states: LinkStatus['state'][] = [];
  let awake = 0;
  const link = createLink({
    open(address) {
      const socket = new FakeSocket(address);
      sockets.push(socket);
      return socket;
    },
    run,
    needs,
    report: (status) => states.push(status.state),
    browser: 'firefox',
    keepAwake: () => void awake++,
  });
  return { link, sockets, states, last: () => sockets.at(-1)!, awake: () => awake };
}

/** Let what was started with `void` run on. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('the line to OpenCode', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('does nothing while the mode is off', () => {
    const { link, sockets, states } = rig();
    link.apply(DEFAULT_SETTINGS);
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(0);
    expect(states).toEqual([]);
    expect(link.status().state).toBe('off');
  });

  it('does not connect without a token, and says so', () => {
    const { link, sockets } = rig();
    link.apply({ ...ON, token: '' });
    expect(sockets).toHaveLength(0);
    expect(link.status().state).toBe('no-token');
  });

  it('connects to this computer only, says hello, and is connected once welcomed', () => {
    const { link, last, states } = rig();
    link.apply(ON);
    expect(last().address).toBe('ws://127.0.0.1:8765/');
    expect(last().address).not.toContain('secret');
    last().open();
    expect(last().sent).toEqual([{ type: 'hello', version: 1, token: 'secret', browser: 'firefox' }]);
    expect(link.status().state).toBe('connecting');
    last().say({ type: 'welcome' });
    expect(states).toEqual(['connecting', 'connected']);
  });

  it('answers a request with its result', async () => {
    const asked: unknown[] = [];
    const { link, last } = rig(async (action, args) => {
      asked.push([action, args]);
      return { text: 'hello' };
    });
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'request', id: '42', action: 'read', args: { tabId: 7 } });
    await settle();
    expect(asked).toEqual([['read', { tabId: 7 }]]);
    expect(last().responses()).toEqual([{ type: 'response', id: '42', ok: true, result: { text: 'hello' } }]);
  });

  it('answers a failed request with a code and a message', async () => {
    const { link, last } = rig(async () => {
      throw new ActionError('STALE_ELEMENT', 'the page changed');
    });
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'request', id: '1', action: 'act', args: {} });
    last().say({ type: 'request', id: '2' });
    await settle();
    expect(last().responses()).toEqual([
      { type: 'response', id: '2', ok: false, error: { code: 'BAD_REQUEST', message: 'The request names no action.' } },
      { type: 'response', id: '1', ok: false, error: { code: 'STALE_ELEMENT', message: 'the page changed' } },
    ]);
  });

  it('takes a request as a welcome: the token was right', () => {
    const { link, last } = rig();
    link.apply(ON);
    last().open();
    last().say({ type: 'request', id: '1', action: 'status', args: {} });
    expect(link.status().state).toBe('connected');
  });

  it('stops the work when a request is cancelled, and says CANCELLED', async () => {
    let seen: AbortSignal | undefined;
    const { link, last } = rig((_action, _args, signal) => {
      seen = signal;
      return new Promise(() => {});
    });
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'request', id: '9', action: 'open', args: {} });
    await settle();
    expect(seen?.aborted).toBe(false);
    last().say({ type: 'cancel', id: '9' });
    await settle();
    expect(seen?.aborted).toBe(true);
    expect(last().responses()).toMatchObject([{ id: '9', ok: false, error: { code: 'CANCELLED' } }]);
  });

  it('gives up on a request after 30 seconds, or after the time the request names', async () => {
    const { link, last } = rig(() => new Promise(() => {}));
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'request', id: 'slow', action: 'open', args: {} });
    last().say({ type: 'request', id: 'quick', action: 'open', args: {}, timeoutMs: 2000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(last().responses()).toMatchObject([{ id: 'quick', ok: false, error: { code: 'TIMEOUT' } }]);
    await vi.advanceTimersByTimeAsync(REQUEST_MS);
    expect(last().responses()).toMatchObject([{ id: 'quick' }, { id: 'slow', ok: false, error: { code: 'TIMEOUT' } }]);
  });

  it('gives a wait the time it asks for, unless the request names its own', async () => {
    const { link, last } = rig(() => new Promise(() => {}), timeNeeded);
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'request', id: 'long', action: 'wait', args: { text: 'Done', timeout: 60 } });
    last().say({ type: 'request', id: 'act', action: 'act', args: { action: 'wait_for', text: 'Done', seconds: 45 } });
    last().say({ type: 'request', id: 'short', action: 'wait', args: { text: 'Done', timeout: 5 } });
    last().say({ type: 'request', id: 'named', action: 'wait', args: { text: 'Done', timeout: 60 }, timeoutMs: 20_000 });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(last().responses().map((one) => one.id)).toEqual(['named']);
    // A short wait still has the 30 seconds every request has.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(last().responses().map((one) => one.id)).toEqual(['named', 'short']);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(last().responses().map((one) => one.id)).toEqual(['named', 'short', 'act']);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(last().responses().map((one) => one.id)).toEqual(['named', 'short', 'act', 'long']);
    expect(timeNeeded('open', { timeout: 60 })).toBeUndefined();
    expect(timeNeeded('act', { action: 'click', timeout: 60 })).toBeUndefined();
  });

  it('does not work on two requests with the same id', async () => {
    const { link, last } = rig(() => new Promise(() => {}));
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'request', id: '1', action: 'open', args: {} });
    last().say({ type: 'request', id: '1', action: 'open', args: {} });
    await settle();
    expect(last().responses()).toMatchObject([{ id: '1', ok: false, error: { code: 'BAD_REQUEST' } }]);
  });

  it('says "wrong token" when it is turned down, by message or by the way the line is closed', () => {
    const byMessage = rig();
    byMessage.link.apply(ON);
    byMessage.last().open();
    byMessage.last().say({ type: 'rejected', code: 'BAD_TOKEN', message: 'The token does not match.' });
    expect(byMessage.link.status()).toMatchObject({ state: 'wrong-token', detail: 'The token does not match.' });
    expect(byMessage.last().closed).toBe(true);

    const byClose = rig();
    byClose.link.apply(ON);
    byClose.last().open();
    byClose.last().drop(CLOSE_WRONG_TOKEN);
    expect(byClose.link.status().state).toBe('wrong-token');
  });

  it('connects again when the token is changed', () => {
    const { link, sockets, last } = rig();
    link.apply(ON);
    last().open();
    last().say({ type: 'rejected', code: 'BAD_TOKEN', message: '' });
    link.apply({ ...ON, token: 'right' });
    expect(sockets).toHaveLength(2);
    last().open();
    expect(last().sent[0]).toMatchObject({ type: 'hello', token: 'right' });
    last().say({ type: 'welcome' });
    expect(link.status().state).toBe('connected');
  });

  it('tries again after 1 second, then ever later, up to 30 seconds apart', () => {
    const { link, sockets, last, states } = rig();
    link.apply(ON);
    const waits = [1000, 2000, 4000, 8000, 16000, 30000, 30000];
    waits.forEach((wait, at) => {
      last().drop();
      vi.advanceTimersByTime(wait - 1);
      expect(sockets).toHaveLength(at + 1);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(at + 2);
    });
    expect(states).toEqual(['connecting', 'disconnected']);
  });

  it('starts over at 1 second once it was connected', () => {
    const { link, sockets, last } = rig();
    link.apply(ON);
    last().drop();
    vi.advanceTimersByTime(1000);
    last().drop();
    vi.advanceTimersByTime(2000);
    last().open();
    last().say({ type: 'welcome' });
    expect(link.status().state).toBe('connected');
    last().drop();
    expect(link.status()).toMatchObject({ state: 'disconnected', detail: 'the connection dropped' });
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(4);
  });

  it('stops all work at once when the line drops, and answers into nothing', async () => {
    let seen: AbortSignal | undefined;
    const { link, last } = rig((_action, _args, signal) => {
      seen = signal;
      return new Promise(() => {});
    });
    link.apply(ON);
    const first = last();
    first.open();
    first.say({ type: 'welcome' });
    first.say({ type: 'request', id: '1', action: 'open', args: {} });
    await settle();
    first.drop();
    await settle();
    expect(seen?.aborted).toBe(true);
    expect(first.responses()).toEqual([]);
  });

  it('gives up on something that listens on the port but is not OpenCode', () => {
    const { link, sockets, last } = rig();
    link.apply(ON);
    last().open();
    vi.advanceTimersByTime(WELCOME_MS);
    expect(link.status().state).toBe('disconnected');
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
  });

  it('says it is still there every 20 seconds, and keeps the background script awake while trying', () => {
    const { link, last, awake } = rig();
    link.apply(ON);
    vi.advanceTimersByTime(KEEPALIVE_MS);
    // Not connected yet: nothing to send, but the script is kept awake to try again.
    expect(awake()).toBe(1);
    last().open();
    last().say({ type: 'welcome' });
    vi.advanceTimersByTime(KEEPALIVE_MS * 2);
    expect(last().sent.filter((message) => message.type === 'ping')).toHaveLength(2);
    expect(awake()).toBe(3);
  });

  it('answers a ping', () => {
    const { link, last } = rig();
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    last().say({ type: 'ping' });
    expect(last().sent.at(-1)).toEqual({ type: 'pong' });
  });

  it('lets go for good when the mode is switched off', () => {
    const { link, sockets, last, awake } = rig();
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    link.apply({ ...ON, on: false });
    expect(last().closed).toBe(true);
    expect(link.status().state).toBe('off');
    vi.advanceTimersByTime(300_000);
    expect(sockets).toHaveLength(1);
    expect(awake()).toBe(0);
  });

  it('leaves a line that is up alone when the same settings come again', () => {
    const { link, sockets, last } = rig();
    link.apply(ON);
    last().open();
    last().say({ type: 'welcome' });
    link.apply({ ...ON });
    expect(sockets).toHaveLength(1);
    expect(link.status().state).toBe('connected');
  });
});

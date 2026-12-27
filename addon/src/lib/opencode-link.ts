import {
  ActionError,
  addressOf,
  type BrowserName,
  CLOSE_WRONG_TOKEN,
  DEFAULT_SETTINGS,
  errorOf,
  type FromAddon,
  KEEPALIVE_MS,
  type LinkState,
  type LinkStatus,
  type OpenCodeSettings,
  PROTOCOL,
  readMessage,
  REQUEST_MS,
  REQUEST_MS_MAX,
  REQUEST_MS_MIN,
  retryDelay,
  sameSettings,
  WELCOME_MS,
} from './opencode';

/**
 * The line to OpenCode: connecting, saying hello, answering requests, and
 * connecting again when the line drops (after 1 second at first, then longer,
 * up to 30 seconds between tries).
 *
 * Nothing of the browser is in here: the socket and what carries out a
 * request are handed in, so the whole of it can be tested without either.
 */

/** As much of a WebSocket as is used. */
export interface SocketLike {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface LinkDeps {
  /** Open a socket to this address. May throw. */
  open(address: string): SocketLike;
  /** Carry out one request. `signal` is aborted when it is cancelled, takes too long, or the line drops. */
  run(action: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown>;
  /** Told whenever what the connection is doing changes. */
  report(status: LinkStatus): void;
  browser: BrowserName;
  /** How long a request is known to need, in milliseconds, when it says so itself (a wait). It then gets that long instead of 30 seconds, unless the request names its own time. */
  needs?(action: string, args: Record<string, unknown>): number | undefined;
  /** Called every 20 seconds while the mode is on, connected or not: keeps the background script from being put to sleep. */
  keepAwake?(): void;
}

export interface Link {
  /** Use these settings: connects, connects anew, or lets go, as they say. */
  apply(settings: OpenCodeSettings): void;
  status(): LinkStatus;
}

export function createLink(deps: LinkDeps): Link {
  let settings: OpenCodeSettings = DEFAULT_SETTINGS;
  let status: LinkStatus = { state: 'off', at: Date.now() };
  let socket: SocketLike | null = null;
  let welcomed = false;
  /** Tries since the last time it was connected. */
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let welcomeWait: ReturnType<typeof setTimeout> | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;
  /** The requests being worked on, by id. */
  const working = new Map<string | number, AbortController>();

  const say = (state: LinkState, detail?: string) => {
    if (status.state === state && status.detail === detail) return;
    status = { state, ...(detail ? { detail } : {}), at: Date.now() };
    deps.report(status);
  };

  const sendOn = (line: SocketLike, message: FromAddon) => {
    try {
      line.send(JSON.stringify(message));
    } catch {
      // The line is gone: its close follows.
    }
  };

  /** Stop everything that is being worked on: nobody is left to hear the answers. */
  const dropWork = () => {
    for (const controller of working.values()) controller.abort(new ActionError('CANCELLED', 'The connection to OpenCode dropped.'));
    working.clear();
  };

  /** Let go of the socket without its events being acted on any more. */
  const letGo = () => {
    clearTimeout(welcomeWait);
    const old = socket;
    socket = null;
    welcomed = false;
    dropWork();
    if (!old) return;
    old.onopen = old.onmessage = old.onclose = old.onerror = null;
    try {
      old.close();
    } catch {
      // Closed already.
    }
  };

  const tryAgain = () => {
    clearTimeout(retry);
    if (!settings.on || !settings.token) return;
    retry = setTimeout(connect, retryDelay(attempt));
  };

  /** The line is down: say why, and try again later. */
  const down = (state: 'disconnected' | 'wrong-token', detail?: string) => {
    letGo();
    say(state, detail);
    tryAgain();
  };

  async function answer(line: SocketLike, id: string | number, action: string, args: Record<string, unknown>, timeoutMs?: number) {
    if (working.has(id)) {
      sendOn(line, { type: 'response', id, ok: false, error: { code: 'BAD_REQUEST', message: `A request with the id ${JSON.stringify(id)} is being worked on already.` } });
      return;
    }
    const controller = new AbortController();
    working.set(id, controller);
    const allowed = Math.max(REQUEST_MS_MIN, Math.min(REQUEST_MS_MAX, timeoutMs ?? Math.max(REQUEST_MS, deps.needs?.(action, args) ?? 0)));
    const timer = setTimeout(() => controller.abort(new ActionError('TIMEOUT', `It took longer than ${Math.round(allowed / 1000)} seconds.`)), allowed);
    // Answered the moment it is stopped, whatever the work itself is still doing.
    const stopped = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    });
    try {
      const result = await Promise.race([deps.run(action, args, controller.signal), stopped]);
      if (socket === line) sendOn(line, { type: 'response', id, ok: true, result: result ?? null });
    } catch (error) {
      if (socket === line) sendOn(line, { type: 'response', id, ok: false, error: errorOf(error) });
    } finally {
      clearTimeout(timer);
      if (working.get(id) === controller) working.delete(id);
    }
  }

  function connect() {
    clearTimeout(retry);
    letGo();
    if (!settings.on || !settings.token) return;
    attempt++;
    let line: SocketLike;
    try {
      line = deps.open(addressOf(settings.port));
    } catch {
      return down('disconnected');
    }
    socket = line;

    line.onopen = () => {
      if (socket !== line) return;
      sendOn(line, { type: 'hello', version: PROTOCOL, token: settings.token, browser: deps.browser });
      welcomeWait = setTimeout(() => {
        if (socket === line && !welcomed) down('disconnected', `what listens on port ${settings.port} did not answer as OpenCode would`);
      }, WELCOME_MS);
    };

    line.onmessage = (event) => {
      if (socket !== line) return;
      const message = readMessage(event.data);
      if (!message) return;
      if ('bad' in message) {
        sendOn(line, { type: 'response', id: message.bad, ok: false, error: { code: 'BAD_REQUEST', message: message.why } });
        return;
      }
      switch (message.type) {
        case 'welcome':
        case 'request':
          // A request says as much as a welcome: the token was taken.
          if (!welcomed) {
            welcomed = true;
            attempt = 0;
            clearTimeout(welcomeWait);
            say('connected');
          }
          if (message.type === 'request') void answer(line, message.id, message.action, message.args, message.timeoutMs);
          return;
        case 'rejected':
          if (message.code === 'BAD_TOKEN') return down('wrong-token', message.message || undefined);
          return down('disconnected', message.message || 'OpenCode turned the connection down');
        case 'cancel':
          working.get(message.id)?.abort(new ActionError('CANCELLED', 'Cancelled by OpenCode.'));
          return;
        case 'ping':
          sendOn(line, { type: 'pong' });
          return;
        case 'pong':
          return;
      }
    };

    line.onclose = (event) => {
      if (socket !== line) return;
      if (event?.code === CLOSE_WRONG_TOKEN) return down('wrong-token', event.reason || undefined);
      down('disconnected', welcomed ? 'the connection dropped' : undefined);
    };
    // A failed connection ends in onclose as well: that is where it is dealt with.
    line.onerror = () => {};
  }

  /** Every 20 seconds: tell OpenCode the add-on is there, and the browser that this script is in use. */
  const tick = () => {
    deps.keepAwake?.();
    if (socket && welcomed) sendOn(socket, { type: 'ping' });
  };

  return {
    apply(next) {
      const before = settings;
      settings = next;
      const wanted = next.on && next.token !== '';
      if (!wanted) {
        clearTimeout(retry);
        clearInterval(beat);
        beat = undefined;
        letGo();
        say(next.on ? 'no-token' : 'off');
        return;
      }
      beat ??= setInterval(tick, KEEPALIVE_MS);
      // The same settings, and a line that is up or on its way: nothing to do.
      if (sameSettings(before, next) && socket) return;
      attempt = 0;
      say('connecting');
      connect();
    },
    status: () => status,
  };
}

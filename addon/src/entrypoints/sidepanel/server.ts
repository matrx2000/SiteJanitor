import { browser } from '#imports';
import type { LoginStep, PublishedApi, PublishRequest, ServerLogin, ServerSettings } from '@/lib/types';

/**
 * Talking to a SiteJanitor server.
 *
 * Only the recipe travels: what to grab and when. The server then reads the
 * page itself. Nothing from your browser session (cookies, page contents)
 * is sent.
 */

const KEY = 'server';
export const DEFAULT_ADDRESS = 'http://127.0.0.1:8787';

export class ServerError extends Error {
  constructor(
    readonly kind: 'unreachable' | 'key' | 'rejected',
    message: string,
  ) {
    super(message);
  }
}

export async function loadServer(): Promise<ServerSettings | null> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as ServerSettings | undefined;
  return stored?.url && stored.key ? stored : null;
}

export const saveServer = (settings: ServerSettings) => browser.storage.local.set({ [KEY]: settings });
export const forgetServer = () => browser.storage.local.remove(KEY);

async function call<T>(server: ServerSettings, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(server.url + path, {
      ...init,
      headers: { 'X-API-Key': server.key, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      credentials: 'omit',
    });
  } catch {
    throw new ServerError('unreachable', `No answer from ${server.url}. Is the server running, and is the address right?`);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // not JSON: handled below
  }
  if (response.status === 401) throw new ServerError('key', 'The server did not accept that API key.');
  if (!response.ok || body === null) {
    const reason = (body as { error?: string } | null)?.error;
    throw new ServerError('rejected', reason ?? `The server answered with an error (${response.status}).`);
  }
  return body as T;
}

/** Check that the address is a SiteJanitor server and that the key works. */
export async function connect(server: ServerSettings): Promise<void> {
  const health = await call<{ app?: string }>(server, '/api/health').catch((error: unknown) => {
    if (error instanceof ServerError && error.kind === 'rejected') {
      throw new ServerError('unreachable', `${server.url} answered, but it is not a SiteJanitor server.`);
    }
    throw error;
  });
  if (health.app !== 'SiteJanitor') {
    throw new ServerError('unreachable', `${server.url} answered, but it is not a SiteJanitor server.`);
  }
  await call(server, '/api/apis');
}

export const previewSchedule = (server: ServerSettings, text: string) =>
  call<{ description: string; nextRunAt: string | null; kind: 'manual' | 'interval' | 'clock' }>(
    server,
    `/api/schedule?text=${encodeURIComponent(text)}`,
  );

export const publish = (server: ServerSettings, name: string, recipe: PublishRequest) =>
  call<PublishedApi>(server, `/api/apis/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify(recipe) });

export const status = (server: ServerSettings, name: string) =>
  call<PublishedApi>(server, `/api/apis/${encodeURIComponent(name)}`);

// ── Sign-ins ────────────────────────────────────────────────────────────────
// A recorded sign-in is the one thing that carries a password to the server.
// It is only ever sent when you press "Save" on a recording.

const loginPath = (name: string) => `/api/logins/${encodeURIComponent(name)}`;

export const listLogins = (server: ServerSettings) =>
  call<{ logins: ServerLogin[] }>(server, '/api/logins').then((answer) => answer.logins);

export const getLogin = (server: ServerSettings, name: string) => call<ServerLogin>(server, loginPath(name));

export const saveLogin = (server: ServerSettings, name: string, url: string, steps: LoginStep[]) =>
  call<ServerLogin>(server, loginPath(name), {
    method: 'PUT',
    body: JSON.stringify({ url, steps: steps.map(({ label: _label, ...step }) => step) }),
  });

export const testLogin = (server: ServerSettings, name: string) =>
  call<ServerLogin>(server, `${loginPath(name)}/test`, { method: 'POST' });

export const deleteLogin = (server: ServerSettings, name: string) =>
  call<{ deleted: string }>(server, loginPath(name), { method: 'DELETE' });

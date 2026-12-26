import { useSyncExternalStore } from 'react';
import { permissionFor } from '@/lib/permissions';
import { originsMissing, requestOrigin, requestOrigins } from './bridge';
import { Icon } from './Icon';
import { permissionsNow } from './permissions';
import { engineNow } from './search';

/**
 * Asking before the assistant does something that reaches further than
 * looking at the page and setting up the panel.
 *
 * - Running code on the page. Code in a page can do whatever the page can
 *   do, as you: read what is on it, press its buttons, send things from your
 *   signed-in session.
 * - Using its mouse and keyboard on the page: clicking, typing, pressing a
 *   key. A click can buy, send or delete.
 * - Searching the internet, and opening an address in a new tab. That leaves
 *   the page you chose to work on, and an address can carry anything in it.
 *
 * A page can hold text written to talk a model into just these things. So
 * none of them happens on the model's word alone: you are shown what it
 * wants to do, and you decide. For code and for the mouse you can choose not
 * to be asked again on that site for the rest of the conversation; a search
 * and a new tab are asked about every time.
 *
 * The one way round the question is the user's own: in the panel's Settings
 * they can switch it off for each of these (lib/permissions.ts), and on again.
 */

type Ask =
  | { kind: 'code'; code: string; why: string; host: string }
  /**
   * `what`: what the assistant wants to do, e.g. `click <a> "Next"`. `leads`: where a link leads.
   * `sites`: the sites SiteJanitor would lose sight of when this opens another page (see askToAct).
   */
  | { kind: 'mouse'; what: string; leads: string; host: string; sites: string[] }
  /** `search`: what is searched for, when the address is a search. */
  | { kind: 'open'; url: string; search: string };

type Answer = 'once' | 'always' | 'no';

type Pending = Ask & { id: number; settle(answer: Answer, access?: Promise<boolean>): void };

let pending: Pending | null = null;
/** What you chose not to be asked about again, for this conversation: "code on example.com". */
const trusted = new Set<string>();
/** Sites the browser's own question about access was answered with no for: it is not put again in this conversation. */
const declined = new Set<string>();
let nextId = 1;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((watcher) => watcher());

interface Reply {
  allowed: boolean;
  /** For a new tab: whether the browser gave SiteJanitor access to that site. */
  access?: Promise<boolean>;
}

function ask(request: Ask): Promise<Reply> {
  // The user's own standing permission, from the Settings tab.
  if (permissionsNow()[permissionFor(request)] === 'allow') return Promise.resolve({ allowed: true });
  const mark = request.kind === 'open' ? null : `${request.kind} on ${request.host}`;
  if (mark && trusted.has(mark)) return Promise.resolve({ allowed: true });
  pending?.settle('no');
  return new Promise((resolve) => {
    const id = nextId++;
    pending = {
      ...request,
      id,
      settle(answer, access) {
        if (pending?.id !== id) return;
        pending = null;
        if (answer === 'always' && mark) trusted.add(mark);
        changed();
        resolve({ allowed: answer !== 'no', ...(access ? { access } : {}) });
      },
    };
    changed();
  });
}

/** Ask whether this code may run. Resolves to false when you say no, or stop the assistant. */
export const askToRun = async (code: string, why: string, host: string) => (await ask({ kind: 'code', code, why, host })).allowed;

/**
 * Ask whether the assistant may do this with its mouse or keyboard: `what`
 * says it in words, `page` is the page it is on, `leads` where a link leads.
 *
 * A click can open another page. The access the toolbar button gave ends
 * there, and the assistant would be left without a page to work on. So with
 * your yes, the browser is asked in the same click to let SiteJanitor see the
 * site (and the one a link leads to), unless it may already. Your no to that
 * does not stop the click: the assistant is then told that it cannot see the
 * new page.
 */
export async function askToAct(what: string, page: { host: string; url: string }, leads = ''): Promise<boolean> {
  const sites = (await originsMissing([page.url, leads])).filter((site) => !declined.has(site));
  const reply = await ask({ kind: 'mouse', what, leads, host: page.host, sites });
  if (!reply.allowed) return false;
  // The browser's question is answered before the click: afterwards the page may be another one already.
  await reply.access;
  return true;
}

/** Put the browser's question about these sites, and remember a no. */
function allowSites(sites: string[]): Promise<boolean> {
  const asked = requestOrigins(sites);
  void asked.then((given) => {
    if (!given) sites.forEach((site) => declined.add(site));
  });
  return asked;
}

/** "https://shop.example/*" as "shop.example". */
const siteName = (pattern: string) => pattern.split('/')[2] ?? pattern;

/**
 * Ask whether this address may be opened in a new tab. With your yes, the
 * browser is asked in the same click to let SiteJanitor see that site (it only
 * asks in direct answer to a click): without that, the assistant could open
 * the page but not read it. Null when you say no.
 */
export async function askToOpen(url: string, search = ''): Promise<{ access: boolean } | null> {
  const reply = await ask({ kind: 'open', url, search });
  if (!reply.allowed) return null;
  // Without a question there was no click to ask the browser from: the assistant can read the
  // new page only if SiteJanitor may see that site already.
  if (reply.access === undefined) return { access: (await originsMissing([url])).length === 0 };
  return { access: await reply.access };
}

/** The assistant was stopped: a question still open is answered with no. */
export const cancelAsk = () => pending?.settle('no');

/** A new conversation asks again. */
export function forgetTrust() {
  trusted.clear();
  declined.clear();
  cancelAsk();
}

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

/** True while a question is open and waits for an answer. */
export const useAsking = () => useSyncExternalStore(subscribe, () => pending !== null);

/** The question, while one is open: shown in the conversation. */
export function Question() {
  const request = useSyncExternalStore(subscribe, () => pending);
  if (!request) return null;
  // A question nobody sees is never answered.
  const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

  if (request.kind === 'open') {
    const site = new URL(request.url).hostname;
    return (
      <div className="run-ask" role="alertdialog" aria-label={request.search ? 'The assistant wants to search the internet' : 'The assistant wants to open a new tab'} ref={inSight}>
        <p>
          <Icon name="shield" size={14} />{' '}
          <strong>{request.search ? `The assistant wants to search the internet (${engineNow().name}) for:` : 'The assistant wants to open this address in a new tab:'}</strong>
        </p>
        <pre>{request.search || request.url}</pre>
        <p className="hint">
          {request.search ? 'The search opens in a new tab' : 'It opens in a new tab'}, and the assistant carries on there. Your browser may ask you to let
          SiteJanitor see {site}: without that, the assistant cannot read the page it opens. The tab you are on stays open.
        </p>
        <div className="form-buttons">
          {/* The browser's own question has to be asked straight from this click. */}
          <button className="btn primary" onClick={() => request.settle('once', requestOrigin(request.url))}>
            {request.search ? 'Search' : 'Open it'}
          </button>
          <button className="btn danger" onClick={() => request.settle('no')}>
            {request.search ? 'Don’t search' : 'Don’t open'}
          </button>
        </div>
      </div>
    );
  }

  if (request.kind === 'mouse') {
    return (
      <div className="run-ask" role="alertdialog" aria-label="The assistant wants to use its mouse on the page" ref={inSight}>
        <p>
          <Icon name="pointer" size={14} /> <strong>The assistant wants to do this on {request.host || 'the page'}:</strong>
        </p>
        <pre>{request.what}</pre>
        {request.leads && <p className="run-why">It leads to {request.leads}</p>}
        <p className="hint">
          Its cursor is on the page where it would act. It acts as you, with everything you are signed in to there: a click
          can buy, send or delete. Passwords it never types.
        </p>
        {request.sites.length > 0 && (
          <p className="hint">
            Your browser may ask you to let SiteJanitor see {request.sites.map(siteName).join(' and ')}. The access its toolbar
            button gave ends when a click opens another page: without this, the assistant cannot carry on there.
          </p>
        )}
        <div className="form-buttons">
          {/* The browser's own question has to be asked straight from this click. */}
          <button className="btn primary" onClick={() => request.settle('once', allowSites(request.sites))}>
            Allow
          </button>
          <button
            className="btn"
            title="Do not ask again about the mouse and keyboard on this site, until you start a new chat"
            onClick={() => request.settle('always', allowSites(request.sites))}
          >
            Allow, and don&apos;t ask again in this chat
          </button>
          <button className="btn danger" onClick={() => request.settle('no')}>
            Don&apos;t allow
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="run-ask" role="alertdialog" aria-label="The assistant wants to run code on the page" ref={inSight}>
      <p>
        <Icon name="shield" size={14} /> <strong>The assistant wants to run this code on {request.host || 'the page'}.</strong>
      </p>
      {request.why && <p className="run-why">{request.why}</p>}
      <pre>{request.code}</pre>
      <p className="hint">
        It runs as the page itself, with everything you are signed in to there. Run it only if you see what it does.
        It cannot be taken back, except by reloading the page.
      </p>
      <div className="form-buttons">
        <button className="btn primary" onClick={() => request.settle('once')}>
          Run it
        </button>
        <button className="btn" title="Do not ask again on this site, until you start a new chat" onClick={() => request.settle('always')}>
          Run, and don&apos;t ask again in this chat
        </button>
        <button className="btn danger" onClick={() => request.settle('no')}>
          Don&apos;t run
        </button>
      </div>
    </div>
  );
}

import { useSyncExternalStore } from 'react';
import { Icon } from './Icon';

/**
 * Asking before the assistant runs code on the page.
 *
 * Code that runs in a page can do whatever the page can do, as you: read
 * what is on it, press its buttons, send things from your signed-in session.
 * And a page can hold text written to talk a model into doing just that. So
 * no code runs on the model's word alone: you are shown it, and you decide.
 */

export interface RunRequest {
  id: number;
  code: string;
  /** What the assistant says the code does. */
  why: string;
  /** The site the code would run on. */
  host: string;
}

type Answer = 'once' | 'always' | 'no';

let pending: (RunRequest & { settle(answer: Answer): void }) | null = null;
/** The site on which you chose not to be asked again, for this conversation. */
let trusted: string | null = null;
let nextId = 1;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((watcher) => watcher());

/** Ask whether this code may run. Resolves to false when you say no, or stop the assistant. */
export function askToRun(code: string, why: string, host: string): Promise<boolean> {
  if (trusted !== null && trusted === host) return Promise.resolve(true);
  pending?.settle('no');
  return new Promise((resolve) => {
    const id = nextId++;
    pending = {
      id,
      code,
      why,
      host,
      settle(answer) {
        if (pending?.id !== id) return;
        pending = null;
        if (answer === 'always') trusted = host;
        changed();
        resolve(answer !== 'no');
      },
    };
    changed();
  });
}

/** The assistant was stopped: a question still open is answered with no. */
export const cancelAsk = () => pending?.settle('no');

/** A new conversation asks again. */
export function forgetTrust() {
  trusted = null;
  cancelAsk();
}

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

/** The question, while one is open: shown in the conversation. */
export function RunQuestion() {
  const request = useSyncExternalStore(subscribe, () => pending);
  if (!request) return null;
  return (
    <div
      className="run-ask"
      role="alertdialog"
      aria-label="The assistant wants to run code on the page"
      // A question nobody sees is never answered.
      ref={(el) => el?.scrollIntoView({ block: 'nearest' })}
    >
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

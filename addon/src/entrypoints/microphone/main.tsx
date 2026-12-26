import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from '#imports';
import '../sidepanel/style.css';
import './microphone.css';
import { Logo } from '../sidepanel/Logo';

/**
 * Asks the browser to allow SiteJanitor the microphone, for dictation with the Blurt add-on (see
 * lib/blurt.ts). It is a page in a tab because that is where Firefox shows its question reliably;
 * asked from the side panel, the question did not reach the user.
 */
type State = 'checking' | 'ask' | 'asking' | 'allowed' | 'tab-only' | 'refused' | 'missing';

/** True when the browser has the permission on record for the add-on, not just for this tab. */
async function onRecord(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state === 'granted';
  } catch {
    return false;
  }
}

function Microphone() {
  const [state, setState] = useState<State>('checking');

  useEffect(() => {
    void onRecord().then((allowed) => setState(allowed ? 'allowed' : 'ask'));
  }, []);

  const allow = async () => {
    setState('asking');
    try {
      // Opened for the question only, and let go of at once. The listening happens inside Blurt.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      setState((await onRecord()) ? 'allowed' : 'tab-only');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      setState(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'refused');
    }
  };
  const close = () => void browser.tabs.getCurrent().then((tab) => (tab?.id === undefined ? undefined : browser.tabs.remove(tab.id)));

  return (
    <main className="mic-page">
      <header>
        <Logo />
        <h1>Microphone for dictation</h1>
      </header>
      <p>
        You pressed Blurt&apos;s microphone button in the SiteJanitor panel. Firefox decides about the microphone by the
        panel the button sits in, so it is <strong>SiteJanitor</strong> that has to be allowed, once.
      </p>
      <p className="quiet">
        SiteJanitor does not listen itself. The sound stays inside Blurt, which turns it into text on this computer; the
        panel gets the text.
      </p>

      {state !== 'allowed' && (
        <>
          <button className="btn primary" onClick={() => void allow()} disabled={state === 'checking' || state === 'asking'}>
            Allow the microphone
          </button>
          <p className="quiet">
            Firefox will ask. Leave <strong>Remember this decision</strong> ticked, or the permission ends with this tab.
          </p>
        </>
      )}

      {state === 'allowed' && (
        <>
          <p className="mic-result" role="status">
            <strong>The microphone is allowed.</strong> Go back to your page, click into a text box in the SiteJanitor panel
            and press the microphone button again.
          </p>
          <button className="btn" onClick={close}>
            Close this tab
          </button>
        </>
      )}
      {state === 'tab-only' && (
        <p className="mic-result problem" role="alert">
          Firefox allowed it for this tab only, because <strong>Remember this decision</strong> was not ticked. Reload this
          page (F5), press the button again and leave it ticked.
        </p>
      )}
      {state === 'refused' && (
        <p className="mic-result problem" role="alert">
          Firefox did not allow the microphone. If you chose <em>Block</em> before: click the icon at the left end of the
          address bar, remove the blocked microphone there, and press the button again.
        </p>
      )}
      {state === 'missing' && (
        <p className="mic-result problem" role="alert">
          No microphone was found. Connect one and press the button again.
        </p>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Microphone />
  </StrictMode>,
);

import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_CLEAN } from '@/lib/clean';
import { allowed, isYolo } from '@/lib/permissions';
import type { CleanOptions } from '@/lib/types';
import { Assistant } from './Assistant';
import { hasAllSites, openHelp, removeAllSites, requestAllSites } from './bridge';
import { Blocked } from './Blocked';
import { BlurtMic } from './BlurtMic';
import { useAssistant } from './chat';
import { Clean } from './Clean';
import { useAsking } from './consent';
import { Dock, oneColumn, useDock } from './Dock';
import { Extract } from './Extract';
import { Icon } from './Icon';
import { Logins } from './Logins';
import { Logo } from './Logo';
import { usePermissions } from './permissions';
import { useRecipes } from './recipes';
import { useSession } from './session';
import { Settings } from './Settings';

/** The tabs. The assistant is not one of them: it stands beside them, in sight together with whichever tab is open. */
type View = 'extract' | 'clean' | 'logins' | 'settings';

/** A tab's name, with a shorter one for when the panel is narrow. */
function TabName({ long, short }: { long: string; short: string }) {
  return (
    <>
      <span className="tab-long">{long}</span>
      <span className="tab-short">{short}</span>
    </>
  );
}

export function App() {
  const session = useSession();
  const recipes = useRecipes();
  // Kept here, so a conversation carries on while the assistant is hidden.
  const assistant = useAssistant(session);
  const [view, setView] = useState<View>('extract');
  const [cleanOptions, setCleanOptions] = useState<CleanOptions>(DEFAULT_CLEAN);
  const [allSites, setAllSites] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const asking = useAsking();
  const dock = useDock();
  const permissions = usePermissions();
  const unasked = allowed(permissions).length;

  useEffect(() => {
    void hasAllSites().then(setAllSites);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  const { refresh, stopPick } = session;

  // Called straight from a click: the browser only shows its permission
  // prompt in direct response to one.
  const setAccess = useCallback(
    (everywhere: boolean) => {
      setAccessOpen(false);
      void (everywhere ? requestAllSites() : removeAllSites()).then(async () => {
        setAllSites(await hasAllSites());
        void refresh();
      });
    },
    [refresh],
  );

  /** The browser's question about every site, put from somewhere else than the two choices above. Straight from a click. */
  const allowAllSites = useCallback(() => {
    const asked = requestAllSites();
    void asked.then(async (given) => {
      setAllSites(await hasAllSites());
      if (given) void refresh();
    });
    return asked;
  }, [refresh]);

  const show = (next: View) => {
    // No room for two columns: the assistant is in the tab's place, and makes way for it.
    if (oneColumn()) dock.setOpen(false);
    if (next === view) return;
    stopPick();
    setView(next);
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Logo />
          <span className="brand-name">SiteJanitor</span>
          {session.page && (
            <span className="host" title={session.page.url}>
              {session.page.host || 'local file'}
            </span>
          )}
          <button
            className={`icon-btn access-btn${allSites ? ' on' : ''}`}
            title="Which pages SiteJanitor may see"
            aria-expanded={accessOpen}
            onClick={() => setAccessOpen(!accessOpen)}
          >
            <Icon name="shield" />
          </button>
          <button className="icon-btn" title="How to use SiteJanitor, with examples" onClick={() => void openHelp()}>
            <Icon name="help" />
          </button>
        </div>

        {accessOpen && (
          <>
            <div className="backdrop" onClick={() => setAccessOpen(false)} />
            <div className="popover" role="dialog" aria-label="Page access">
              <h3>SiteJanitor may see a page…</h3>
              <button className={`choice${allSites ? '' : ' on'}`} onClick={() => setAccess(false)}>
                <span className="radio" />
                <span>
                  <strong>Only when I click its toolbar button</strong>
                  <small>Most private. Recommended.</small>
                </span>
              </button>
              <button className={`choice${allSites ? ' on' : ''}`} onClick={() => setAccess(true)}>
                <span className="radio" />
                <span>
                  <strong>On every site, automatically</strong>
                  <small>Handy when working through many pages. The browser will ask you to confirm.</small>
                </span>
              </button>
              <p className="hint">
                Either way, what SiteJanitor reads stays in your browser, unless you copy, save or publish it, or use the
                assistant: that sends what it looks at to the model you connected.
              </p>
            </div>
          </>
        )}

        {session.connection !== 'connecting' && (
          <nav className="tabs" role="tablist">
            <button role="tab" aria-label="Extract data" aria-selected={view === 'extract'} onClick={() => show('extract')}>
              <Icon name="list" /> <TabName long="Extract data" short="Extract" />
            </button>
            <button role="tab" aria-label="Clean page" aria-selected={view === 'clean'} onClick={() => show('clean')}>
              <Icon name="eraser" /> <TabName long="Clean page" short="Clean" />
            </button>
            <button role="tab" aria-label="Sign-ins" aria-selected={view === 'logins'} onClick={() => show('logins')}>
              <Icon name={session.recording ? 'record' : 'key'} filled={session.recording} /> <TabName long="Sign-ins" short="Sign-ins" />
            </button>
            <button role="tab" aria-label="Settings" aria-selected={view === 'settings'} onClick={() => show('settings')}>
              <Icon name="sliders" /> <TabName long="Settings" short="Settings" />
            </button>
          </nav>
        )}
      </header>

      {/* The tab that is open, and to its right the assistant. */}
      <div className="work">
        <div className="pane">
          {session.connection === 'connecting' && <p className="quiet center">Looking at the page…</p>}
          {session.connection === 'blocked' && view !== 'logins' && view !== 'settings' && (
            // With access to every site already granted, "blocked" can only mean a protected page.
            <Blocked protectedPage={session.protectedPage || allSites} onAllowAll={() => setAccess(true)} />
          )}
          {session.connection === 'ready' && view === 'extract' && <Extract s={session} recipes={recipes} notify={setToast} />}
          {session.connection === 'ready' && view === 'clean' && (
            <Clean s={session} options={cleanOptions} setOptions={setCleanOptions} notify={setToast} />
          )}

          {/* Signing in can lead to a page SiteJanitor may not see: the recording must stay reachable. */}
          {session.connection !== 'connecting' && view === 'logins' && <Logins s={session} notify={setToast} />}

          {session.connection !== 'connecting' && view === 'settings' && <Settings a={assistant} allSites={allSites} setAccess={setAccess} />}
        </div>

        {/* The assistant can still answer questions on a page it cannot see, and says how to let it in. */}
        <Dock state={dock} busy={assistant.busy !== null} asking={asking} flag={isYolo(permissions) ? 'YOLO' : unasked ? `asks less (${unasked} of 4 off)` : ''}>
          {session.connection !== 'connecting' && <Assistant s={session} a={assistant} allSites={allSites} allowAllSites={allowAllSites} />}
        </Dock>
      </div>

      {toast && (
        <div className="toast" role="status">
          <Icon name="check" /> {toast}
        </div>
      )}
      {/* Dictation into the panel's text boxes, when the Blurt add-on is installed. */}
      <BlurtMic />
    </div>
  );
}

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { slugify, slugWhileTyping } from '@/lib/publish';
import type { LoginStep, ServerLogin, ServerSettings } from '@/lib/types';
import { ConnectForm, message } from './ConnectForm';
import { Icon } from './Icon';
import { deleteLogin, getLogin, listLogins, loadServer, saveLogin, testLogin } from './server';
import type { Session } from './session';

const isLocal = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(url);

/** "Type •••••• into Password", "Click Sign in"… */
function StepLine({ step }: { step: LoginStep }) {
  const where = step.label || step.selector;
  if (step.action === 'fill') {
    return (
      <>
        Type <b>{step.secret ? '•'.repeat(8) : step.value || '(nothing)'}</b> into <i>{where}</i>
      </>
    );
  }
  if (step.action === 'press') {
    return (
      <>
        Press <b>{step.key}</b> in <i>{where}</i>
      </>
    );
  }
  return (
    <>
      Click <i>{where}</i>
    </>
  );
}

function when(iso: string): string {
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Sign-ins: record how you sign in to a site, so the server can do the same
 * before it reads pages that need an account.
 */
export function Logins({ s, notify }: { s: Session; notify: (text: string) => void }) {
  const [server, setServer] = useState<ServerSettings | null | undefined>(undefined);
  const [editingServer, setEditingServer] = useState(false);
  const [logins, setLogins] = useState<ServerLogin[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveProblem, setSaveProblem] = useState<string | null>(null);

  const { recording, steps, recordedFrom, page } = s;

  useEffect(() => {
    void loadServer().then(setServer);
  }, []);

  const reload = useCallback(async () => {
    if (!server) return;
    try {
      setLogins(await listLogins(server));
      setProblem(null);
    } catch (error) {
      setProblem(message(error));
    }
  }, [server]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // While the server is trying a sign-in, ask again until it knows.
  const testing = logins?.filter((login) => login.testing).map((login) => login.name) ?? [];
  useEffect(() => {
    if (!server || testing.length === 0) return;
    const timer = setTimeout(() => {
      void Promise.all(testing.map((n) => getLogin(server, n).catch(() => null))).then((answers) => {
        setLogins(
          (before) => before?.map((login) => answers.find((a) => a?.name === login.name) ?? { ...login, testing: false }) ?? before,
        );
      });
    }, 2000);
    return () => clearTimeout(timer);
  }, [server, logins]); // eslint-disable-line react-hooks/exhaustive-deps

  if (server === undefined) return <p className="quiet center">One moment…</p>;

  if (!server || editingServer) {
    return (
      <div className="scroll">
        <section className="card">
          <h2>
            <Icon name="key" /> Sign-ins
          </h2>
          <p className="hint">Sign-ins are kept on your SiteJanitor server, so it can read pages that need an account.</p>
          <ConnectForm
            server={server}
            onConnected={(next) => {
              setServer(next);
              setEditingServer(false);
            }}
            onCancel={() => setEditingServer(false)}
            onForgotten={() => {
              setServer(null);
              setLogins(null);
              setEditingServer(false);
            }}
          />
        </section>
      </div>
    );
  }

  const mark = (login: ServerLogin) =>
    setLogins((before) => before?.map((l) => (l.name === login.name ? login : l)) ?? [login]);

  const tryNow = async (login: ServerLogin) => {
    try {
      mark({ ...(await testLogin(server, login.name)), testing: true });
    } catch (error) {
      setProblem(message(error));
    }
  };

  const remove = async (login: ServerLogin) => {
    setConfirming(null);
    try {
      await deleteLogin(server, login.name);
      notify(`Sign-in "${login.name}" deleted`);
      await reload();
    } catch (error) {
      setProblem(message(error));
    }
  };

  const start = () => {
    setSaveProblem(null);
    setName(slugify((page?.host ?? '').replace(/^www\./, '')));
    s.startRecording();
  };

  const discard = () => {
    s.setSteps([]);
    setSaveProblem(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setSaveProblem(null);
    try {
      const saved = await saveLogin(server, slugify(name), recordedFrom, steps);
      s.setSteps([]);
      notify(`Sign-in "${saved.name}" saved. The server is trying it now.`);
      const rest = (logins ?? []).filter((l) => l.name !== saved.name);
      setLogins([...rest, { ...saved, testing: true }].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      setSaveProblem(message(error));
    } finally {
      setBusy(false);
    }
  };

  const canRecord = Boolean(page && /^https?:/.test(page.url));
  const hasPassword = steps.some((step) => step.secret);

  return (
    <div className="scroll">
      <section className="card">
        <h2>
          <Icon name="key" /> Sign-ins on your server
        </h2>
        <div className="server-line">
          <Icon name="check" size={14} />
          <span title={server.url}>{server.url.replace(/^https?:\/\//, '')}</span>
          <button className="linkish" onClick={() => setEditingServer(true)}>
            Change
          </button>
        </div>
        {problem && <p className="error">{problem}</p>}
        {logins && logins.length === 0 && <p className="empty">None yet. Record one below.</p>}
        {logins && logins.length > 0 && (
          <ul className="logins">
            {logins.map((login) => (
              <li key={login.name}>
                <div className="login-head">
                  <b>{login.name}</b>
                  <span className="quiet" title={login.url}>
                    {login.url.replace(/^https?:\/\//, '').split(/[/?#]/)[0]}
                  </span>
                </div>
                <div className={`login-state ${login.testing ? 'wait' : login.lastError ? 'bad' : login.lastOkAt ? 'good' : ''}`}>
                  {login.testing
                    ? 'The server is signing in…'
                    : login.lastError
                      ? login.lastError
                      : login.lastOkAt
                        ? `Works. Last signed in ${when(login.lastOkAt)}.`
                        : 'Not tried yet.'}
                </div>
                {login.usedBy.length > 0 && <div className="hint">Used by: {login.usedBy.join(', ')}</div>}
                <div className="row-actions">
                  <button className="linkish" disabled={login.testing} onClick={() => void tryNow(login)}>
                    <Icon name="refresh" size={13} /> Try now
                  </button>
                  {confirming === login.name ? (
                    <span>
                      <button className="linkish danger" onClick={() => void remove(login)}>
                        Yes, delete
                      </button>{' '}
                      <button className="linkish" onClick={() => setConfirming(null)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button className="linkish danger" onClick={() => setConfirming(login.name)}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">Choose a sign-in when you publish an API, under “Sign in first”.</p>
      </section>

      <section className="card">
        <h2>
          <Icon name="record" /> Record a sign-in
        </h2>

        {!recording && steps.length === 0 && (
          <>
            <ol className="how">
              <li>Open the site’s sign-in page in this tab. Sign out first if you are signed in.</li>
              <li>Press “Start recording”.</li>
              <li>Sign in as you always do.</li>
              <li>Press “Stop” here.</li>
            </ol>
            <button className="btn primary big" disabled={!canRecord} onClick={start}>
              <Icon name="record" filled /> Start recording
            </button>
            {!canRecord && <p className="hint">Open a web page first.</p>}
          </>
        )}

        {recording && (
          <div className="picking recording">
            <p>
              <strong>Recording.</strong> Sign in on the page now. What you type and click shows up below.
            </p>
            <button className="btn" onClick={s.stopRecording}>
              <Icon name="stop" filled /> Stop
            </button>
          </div>
        )}

        {(recording || steps.length > 0) && (
          <ol className="steps">
            {steps.length === 0 && <li className="quiet">Nothing yet…</li>}
            {steps.map((step, at) => (
              <li key={at}>
                <div className="step-row">
                  <span className="step-text">
                    <StepLine step={step} />
                  </span>
                  <button
                    className="icon-btn"
                    title="Leave this step out"
                    onClick={() => s.setSteps(steps.filter((_, i) => i !== at))}
                  >
                    <Icon name="x" size={13} />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        {!recording && steps.length > 0 && (
          <form className="stack" onSubmit={save}>
            <p className="hint">Remove steps that are not part of signing in, like closing a cookie notice you will not see again.</p>
            <label className="labelled">
              <span>Name</span>
              <input value={name} onChange={(e) => setName(slugWhileTyping(e.target.value))} spellCheck={false} required />
            </label>
            <div className="outcome warn">
              <strong>Saving sends {hasPassword ? 'the password you typed' : 'what you typed'} to your server.</strong> It is
              kept there encrypted and is used only to sign in at {recordedFrom.replace(/^https?:\/\//, '').split(/[/?#]/)[0]}.
              It is never shown again, here or in the console.
              {server.url.startsWith('http://') && !isLocal(server.url) && (
                <> Your server address is plain http: fine inside your VPN, not across the open internet.</>
              )}
            </div>
            <p className="hint">Sites that ask for a captcha or a code from your phone cannot be signed in to this way.</p>
            {saveProblem && <p className="error">{saveProblem}</p>}
            <div className="form-buttons">
              <button className="btn primary" disabled={busy || !name}>
                <Icon name="send" /> {busy ? 'Saving…' : 'Save on the server'}
              </button>
              <button type="button" className="btn" onClick={discard}>
                Discard
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

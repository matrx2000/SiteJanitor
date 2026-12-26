import { useEffect, useState } from 'react';
import { DEFAULT_PORT, HOST, newToken, statusText, validPort } from '@/lib/opencode';
import { copyText } from './bridge';
import { Icon } from './Icon';
import { saveOpenCode, useOpenCode, useOpenCodeStatus } from './opencode-store';

interface Props {
  /** SiteJanitor may see every site, not only the page its button was clicked on. */
  allSites: boolean;
  /** Called straight from a click: the browser only asks in direct answer to one. */
  setAccess: (everywhere: boolean) => void;
}

/**
 * The card on the Settings tab for OpenCode mode (lib/opencode.ts): the
 * switch, the port and the token, and what the connection is doing. Off as
 * the add-on comes.
 */
export function OpenCodeCard({ allSites, setAccess }: Props) {
  const settings = useOpenCode();
  const status = useOpenCodeStatus();
  // What is being typed, kept apart until it is done: every change of the stored settings makes the add-on connect anew.
  const [port, setPort] = useState(String(settings.port));
  const [token, setToken] = useState(settings.token);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setPort(String(settings.port)), [settings.port]);
  useEffect(() => setToken(settings.token), [settings.token]);

  const typedPort = Number(port);
  const portOk = validPort(typedPort);
  const keepPort = () => {
    if (portOk && typedPort !== settings.port) saveOpenCode({ ...settings, port: typedPort });
  };
  const keepToken = (value = token) => {
    if (value.trim() !== settings.token) saveOpenCode({ ...settings, token: value.trim() });
  };
  const onEnter = (keep: () => void) => (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') keep();
  };
  const told = statusText(status, settings.port);

  return (
    <section className="card">
      <h2>
        <Icon name="code" /> OpenCode mode
      </h2>
      <p className="hint">
        Lets a model that runs in OpenCode on this computer use this browser: search, open and read pages, click, type and
        run code on them. SiteJanitor then only carries out what OpenCode sends and says what came of it. It does so in a
        window of its own and leaves your other tabs alone. The assistant here in the panel works as before.
      </p>

      <label className="yolo">
        <input
          type="checkbox"
          checked={settings.on}
          onChange={(event) => {
            saveOpenCode({ ...settings, on: event.target.checked });
            // Nobody clicks SiteJanitor's button on the pages OpenCode opens: it has to be let in everywhere.
            if (event.target.checked && !allSites) setAccess(true);
          }}
        />
        <span>
          <strong>OpenCode mode</strong>
          <small>Connect to OpenCode on this computer ({HOST}), and to nothing else. Off as SiteJanitor comes.</small>
        </span>
      </label>

      {settings.on && (
        <>
          <div className="opencode-fields">
            <label>
              Port
              <input
                type="number"
                aria-label="Port OpenCode listens on"
                min={1024}
                max={65535}
                value={port}
                placeholder={String(DEFAULT_PORT)}
                onChange={(event) => setPort(event.target.value)}
                onBlur={keepPort}
                onKeyDown={onEnter(keepPort)}
              />
            </label>
            <label>
              Token
              <input
                type={shown ? 'text' : 'password'}
                aria-label="Token"
                value={token}
                placeholder="The same one OpenCode holds"
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setToken(event.target.value)}
                onBlur={() => keepToken()}
                onKeyDown={onEnter(() => keepToken())}
              />
            </label>
          </div>
          {!portOk && (
            <p className="error" role="alert">
              The port has to be a number from 1024 to 65535. Port {settings.port} stays in use.
            </p>
          )}
          <div className="opencode-buttons">
            <button className="btn small" onClick={() => setShown(!shown)}>
              {shown ? 'Hide token' : 'Show token'}
            </button>
            <button
              className="btn small"
              disabled={!token.trim()}
              onClick={() => {
                void copyText(token.trim()).then(
                  () => setCopied(true),
                  () => {},
                );
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              <Icon name={copied ? 'check' : 'copy'} /> {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              className="btn small"
              onClick={() => {
                const made = newToken();
                setToken(made);
                keepToken(made);
              }}
            >
              <Icon name="key" /> New token
            </button>
          </div>
          <p className="hint">
            Both sides must hold the same token: paste the one OpenCode shows, or make one here and give it to OpenCode. It
            stays on this computer.
          </p>

          <p className={`opencode-status${told.good ? ' good' : told.bad ? ' bad' : ''}`} role="status">
            <span className="dot" /> {told.text}
          </p>

          {!allSites && (
            <>
              <p className="permission-warning" role="status">
                <strong>SiteJanitor may not see every site yet.</strong> Nobody clicks its toolbar button on the pages
                OpenCode opens, so without that it can open them but not read or use them.
              </p>
              <button className="btn" onClick={() => setAccess(true)}>
                <Icon name="shield" /> Allow on every site
              </button>
            </>
          )}

          <p className="permission-warning" role="status">
            <strong>SiteJanitor asks you nothing in this mode.</strong> What the model in OpenCode decides is carried out:
            OpenCode is where you are asked before a click or code. A web page can hold text written to talk a model into
            things, so use a browser profile of its own for this, one without your sign-ins.
          </p>
          <p className="permission-warning" role="status">
            <strong>You are responsible for what the model does.</strong> It works from this computer and under your IP
            address: to a website, it is you who is visiting. Watch its window while it works. It is up to you to see that
            it does no damage and does not infringe anybody&apos;s rights or property, intellectual property included.
          </p>
        </>
      )}
    </section>
  );
}

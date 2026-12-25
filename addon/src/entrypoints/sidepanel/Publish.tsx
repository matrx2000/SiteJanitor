import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { addressParts, slugify, slugWhileTyping, templateAddress } from '@/lib/publish';
import type { PagingMode, PublishedApi, ServerLogin, ServerSettings } from '@/lib/types';
import { copyText } from './bridge';
import { ConnectForm, message } from './ConnectForm';
import { Icon } from './Icon';
import { listLogins, loadServer, previewSchedule, publish, ServerError, status } from './server';
import type { Session } from './session';

const SCHEDULES = ['every 15 minutes', 'every hour', 'every day at 08:00'];
const PAGING: { mode: PagingMode; label: string }[] = [
  { mode: 'none', label: 'This page' },
  { mode: 'next', label: '"Next" link' },
  { mode: 'scroll', label: 'Scrolling' },
];

/** Step 4: hand the recipe to a SiteJanitor server, which keeps it fresh and serves it as an API. */
export function Publish({ s, notify }: { s: Session; notify: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [server, setServer] = useState<ServerSettings | null>(null);
  const [editingServer, setEditingServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState('every hour');
  const [reading, setReading] = useState<{ ok: boolean; text: string; kind?: string } | null>(null);
  /** Positions of the address parts that change per call. */
  const [changing, setChanging] = useState<ReadonlySet<number>>(new Set());
  const [logins, setLogins] = useState<ServerLogin[]>([]);
  const [login, setLogin] = useState('');
  const [adaptive, setAdaptive] = useState(false);
  const [changeCheck, setChangeCheck] = useState(false);
  const [watch, setWatch] = useState('');
  const [paging, setPaging] = useState<PagingMode>('none');
  const [pageLimit, setPageLimit] = useState(5);
  const [download, setDownload] = useState(false);
  const [published, setPublished] = useState<PublishedApi | null>(null);

  const { source, page, nextLink } = s;
  const host = page?.host ?? '';

  useEffect(() => {
    void loadServer().then(setServer);
  }, []);

  const parts = useMemo(() => addressParts(page?.url ?? ''), [page?.url]);
  useEffect(() => setChanging(new Set()), [page?.url]);

  // The sign-ins the server knows, to choose from.
  useEffect(() => {
    if (!open || !server) return;
    let stale = false;
    listLogins(server)
      .then((found) => !stale && setLogins(found))
      .catch(() => !stale && setLogins([]));
    return () => {
      stale = true;
    };
  }, [open, server]);

  // Suggest a name whenever a different thing is grabbed.
  useEffect(() => {
    if (!source) return;
    const what = source.kind === 'pick' || source.kind === 'css' ? 'items' : source.label;
    setName(slugify(`${host.replace(/^www\./, '')} ${what}`));
    setPublished(null);
  }, [source?.selector, source?.kind, host]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show how the server reads the schedule, as you type.
  useEffect(() => {
    if (!open || !server) return;
    let stale = false;
    const timer = setTimeout(() => {
      previewSchedule(server, schedule)
        .then((preview) => {
          if (stale) return;
          const next = preview.nextRunAt
            ? `, next at ${new Date(preview.nextRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : '';
          setReading({ ok: true, text: preview.description + next, kind: preview.kind });
        })
        .catch((error: unknown) => !stale && setReading({ ok: false, text: message(error) }));
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, server, schedule]);

  // After publishing, follow the first crawl until it has finished.
  useEffect(() => {
    if (!server || !published || (published.state !== 'queued' && published.state !== 'running')) return;
    const timer = setTimeout(() => {
      status(server, published.name)
        .then(setPublished)
        .catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, [server, published]);

  if (!source || !page) return null;

  const interval = reading?.ok === true && reading.kind === 'interval';
  const scheduled = reading?.ok === true && reading.kind !== 'manual';
  const template = templateAddress(page.url, changing);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!server) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await publish(server, slugify(name), {
        url: template.url,
        params: template.params,
        selector: source.selector,
        fields: s.fields,
        login: logins.some((l) => l.name === login) ? login : '',
        adaptive: adaptive && interval,
        changeCheck: changeCheck && scheduled && !login,
        watch: watch.trim(),
        filter: s.filter,
        paging: { mode: paging, nextSelector: paging === 'next' ? (nextLink?.selector ?? '') : '' },
        pageLimit: paging === 'none' ? 1 : pageLimit,
        download,
        schedule,
      });
      setPublished(result);
    } catch (error) {
      setProblem(error instanceof ServerError && error.kind === 'key' ? `${error.message} Reconnect below.` : message(error));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (label: string, text: string) => {
    try {
      await copyText(text);
      notify(`Copied the ${label} address`);
    } catch {
      notify('Copying was blocked by the browser');
    }
  };

  const title = (
    <h2>
      <span className="step">4</span>Publish as an API
    </h2>
  );

  if (!open) {
    return (
      <section className="card">
        {title}
        <p className="hint">
          A SiteJanitor server re-reads this page on a schedule and serves these rows as JSON, CSV or RSS.
        </p>
        <button className="btn" onClick={() => setOpen(true)}>
          <Icon name="send" /> Set up
        </button>
      </section>
    );
  }

  if (!server || editingServer) {
    return (
      <section className="card">
        {title}
        <ConnectForm
          server={server}
          onConnected={(next) => {
            setServer(next);
            setEditingServer(false);
          }}
          onCancel={() => setEditingServer(false)}
          onForgotten={() => {
            setServer(null);
            setEditingServer(false);
          }}
        />
      </section>
    );
  }

  if (published) {
    const waiting = published.state === 'queued' || published.state === 'running';
    return (
      <section className="card">
        {title}
        <div className={`outcome ${waiting ? 'wait' : published.state === 'failing' ? 'bad' : 'good'}`}>
          {waiting && (
            <>
              <strong>Published as “{published.name}”.</strong> The server is reading the page now…
            </>
          )}
          {published.state === 'ok' && (
            <>
              <strong>Live.</strong> The server found {published.rowCount} {published.rowCount === 1 ? 'row' : 'rows'}
              {published.rowCount !== s.visible.length && ` (you see ${s.visible.length} here)`}. {published.scheduleDescription}.
            </>
          )}
          {published.state === 'failing' && (
            <>
              <strong>Published, but the first read failed.</strong> {published.lastError}
            </>
          )}
          {published.state === 'waiting' && <strong>Published.</strong>}
        </div>
        {(['json', 'csv', 'rss'] as const).map((format) => (
          <div className="endpoint" key={format}>
            <b>{format.toUpperCase()}</b>
            <code title={published.endpoints[format]}>{published.endpoints[format]}</code>
            <button className="icon-btn" title={`Copy the ${format.toUpperCase()} address`} onClick={() => void copy(format.toUpperCase(), published.endpoints[format])}>
              <Icon name="copy" size={14} />
            </button>
          </div>
        ))}
        <p className="hint">Send the API key with each request, in an X-API-Key header.</p>
        {Object.keys(published.params ?? {}).length > 0 && (
          <p className="hint">
            Ask for other values by adding them to the address, like{' '}
            <code>
              ?
              {Object.entries(published.params)
                .map(([part, value]) => `${part}=${encodeURIComponent(value)}`)
                .join('&')}
            </code>
            . The server reads that page on the spot and answers when it has it.
          </p>
        )}
        <div className="row-actions">
          <a className="linkish" href={server.url} target="_blank" rel="noreferrer">
            Open the web console
          </a>
          <button className="linkish" onClick={() => setPublished(null)}>
            Change and publish again
          </button>
        </div>
      </section>
    );
  }

  const needsNextLink = paging === 'next' && !nextLink;

  return (
    <section className="card">
      {title}
      <form className="stack" onSubmit={send}>
        <div className="server-line">
          <Icon name="check" size={14} />
          <span title={server.url}>{server.url.replace(/^https?:\/\//, '')}</span>
          <button type="button" className="linkish" onClick={() => setEditingServer(true)}>
            Change
          </button>
        </div>

        <label className="labelled">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(slugWhileTyping(e.target.value))} spellCheck={false} required />
        </label>
        <p className="hint mono">…/data/{name || 'name'}.json</p>

        <label className="labelled">
          <span>Refresh</span>
          <input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="on demand only" spellCheck={false} />
        </label>
        {reading && (
          <p className={reading.ok ? 'hint reading' : 'error'}>
            {reading.ok && <Icon name="clock" size={13} />} {reading.text}
          </p>
        )}
        <div className="chips">
          {SCHEDULES.map((text) => (
            <button type="button" key={text} className={`chip plain${schedule === text ? ' on' : ''}`} onClick={() => setSchedule(text)}>
              {text}
            </button>
          ))}
          <button type="button" className={`chip plain${schedule === '' ? ' on' : ''}`} onClick={() => setSchedule('')}>
            on demand
          </button>
        </div>

        <div className="labelled">
          <span>More pages</span>
          <div className="segmented wide" role="radiogroup" aria-label="More pages">
            {PAGING.map(({ mode, label }) => (
              <button type="button" key={mode} role="radio" aria-checked={paging === mode} onClick={() => setPaging(mode)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {paging === 'next' &&
          (s.picking === 'next' ? (
            <div className="picking">
              <p>
                <strong>Click the link that leads to the next page.</strong>
              </p>
              <button type="button" className="btn" onClick={s.stopPick}>
                Cancel
              </button>
            </div>
          ) : nextLink ? (
            <div className="server-line">
              <Icon name="check" size={14} />
              <span title={nextLink.selector}>
                Next link: “{nextLink.text || nextLink.selector}”
              </span>
              <button type="button" className="linkish" onClick={() => s.startPick('next')}>
                Pick again
              </button>
            </div>
          ) : (
            <button type="button" className="btn" onClick={() => s.startPick('next')}>
              <Icon name="pointer" /> Pick the “next” link on the page
            </button>
          ))}
        {paging === 'scroll' && <p className="hint">For pages that load more items as you scroll down.</p>}
        {paging !== 'none' && (
          <label className="check">
            Stop after
            <input
              className="number"
              type="number"
              min={1}
              max={50}
              value={pageLimit}
              onChange={(e) => setPageLimit(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              aria-label="Page limit"
            />
            {paging === 'scroll' ? 'loads' : 'pages'}
          </label>
        )}

        <label className="check ruled">
          <input type="checkbox" checked={download} onChange={(e) => setDownload(e.target.checked)} />
          Also download the files these rows link to
        </label>
        {download && <p className="hint">New files are saved on the server on every run, in downloads/{name || 'name'}.</p>}

        {parts.length > 0 && (
          <div className="ruled group">
            <span className="group-title">Parts of the address a caller may change</span>
            {parts.map((part) => (
              <label className="check" key={part.index}>
                <input
                  type="checkbox"
                  checked={changing.has(part.index)}
                  onChange={(e) => {
                    const next = new Set(changing);
                    if (e.target.checked) next.add(part.index);
                    else next.delete(part.index);
                    setChanging(next);
                  }}
                />
                <span className="part">
                  <b>{part.name}</b> = {part.value || '(empty)'}
                </span>
              </label>
            ))}
            {changing.size > 0 && (
              <p className="hint mono">
                …/data/{name || 'name'}.json?
                {Object.keys(template.params)
                  .map((part) => `${part}=…`)
                  .join('&')}
              </p>
            )}
          </div>
        )}

        <label className="labelled ruled">
          <span>Sign in first</span>
          <select value={login} onChange={(e) => setLogin(e.target.value)}>
            <option value="">No, the page is public</option>
            {logins.map((l) => (
              <option key={l.name} value={l.name}>
                {l.name}
                {l.lastError ? ' (not working)' : ''}
              </option>
            ))}
          </select>
        </label>
        {logins.length === 0 && <p className="hint">Needs an account? Record how you sign in under the “Sign-ins” tab.</p>}

        <details className="advanced">
          <summary>
            <Icon name="clock" size={13} /> More ways to trigger a crawl
          </summary>
          <label className="check">
            <input type="checkbox" checked={adaptive && interval} disabled={!interval} onChange={(e) => setAdaptive(e.target.checked)} />
            Slow down while nothing changes
          </label>
          <p className="hint">
            {interval
              ? 'Each unchanged crawl doubles the wait, up to 8 times as long. A change brings it back.'
              : 'For “every …” schedules.'}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={changeCheck && scheduled && !login}
              disabled={!scheduled || Boolean(login)}
              onChange={(e) => setChangeCheck(e.target.checked)}
            />
            Ask the site first whether the page changed
          </label>
          <p className="hint">
            {login
              ? 'Not available together with a sign-in.'
              : 'Skips the full crawl when the site says nothing changed. Leave off for pages that fill themselves in with JavaScript.'}
          </p>
          <label className="labelled">
            <span>Watch a feed</span>
            <input
              type="url"
              value={watch}
              onChange={(e) => setWatch(e.target.value)}
              placeholder="https://…/feed.xml or sitemap.xml"
              spellCheck={false}
            />
          </label>
          <p className="hint">Crawls as soon as this RSS feed or sitemap shows something new.</p>
        </details>

        {problem && <p className="error">{problem}</p>}
        <div className="form-buttons">
          <button className="btn primary" disabled={busy || !name || needsNextLink || reading?.ok === false}>
            <Icon name="send" /> {busy ? 'Publishing…' : 'Publish'}
          </button>
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      </form>
    </section>
  );
}

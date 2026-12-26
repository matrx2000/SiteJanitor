import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { browser } from '#imports';
import {
  addressSources,
  cleanFolder,
  defaultFolder,
  type DownloadJob,
  explain,
  folderProblem,
  JOB_KEY,
  type Naming,
  planDownloads,
  type QueueItem,
  tally,
} from '@/lib/downloads';
import { formatBytes } from '@/lib/export';
import { sendDownloads, showInFolder, tabIsPrivate } from './bridge';
import { Icon, type IconName } from './Icon';
import type { Session } from './session';

/** Files drawn in the progress list. The queue itself has no such limit. */
const SHOWN = 300;

type Mode = 'all' | 'few' | 'one';
const MODES: { mode: Mode; label: string }[] = [
  { mode: 'all', label: 'All at once' },
  { mode: 'few', label: 'A few at a time' },
  { mode: 'one', label: 'One by one' },
];

const NAMINGS: { naming: Naming; label: string }[] = [
  { naming: 'site', label: 'As on the site' },
  { naming: 'text', label: 'From the row’s text' },
  { naming: 'numbered', label: 'Numbered, in list order' },
];

/** What is remembered between visits. `folder` only once you have typed your own. */
interface Prefs {
  mode: Mode;
  few: number;
  naming: Naming;
  folder?: string;
}
const PREFS_KEY = 'downloadPrefs';

/** The download job, as the background script keeps it. Null when there is none. */
function useDownloadJob(): DownloadJob | null {
  const [job, setJob] = useState<DownloadJob | null>(null);
  useEffect(() => {
    void browser.storage.session.get(JOB_KEY).then((stored) => setJob((stored[JOB_KEY] as DownloadJob) ?? null));
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'session' && JOB_KEY in changes) setJob((changes[JOB_KEY]!.newValue as DownloadJob) ?? null);
    };
    browser.storage.onChanged.addListener(onChanged);
    // In case a download ended while nothing was listening.
    sendDownloads({ type: 'downloads', action: 'check' });
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);
  return job;
}

/** Bytes received so far for the files under way, by the browser's download id. */
function useBytes(watching: boolean): ReadonlyMap<number, { received: number; total: number }> {
  const [bytes, setBytes] = useState<ReadonlyMap<number, { received: number; total: number }>>(new Map());
  useEffect(() => {
    if (!watching) return;
    const look = () =>
      void browser.downloads
        .search({ state: 'in_progress' })
        .then((found) => setBytes(new Map(found.map((d) => [d.id, { received: d.bytesReceived, total: d.totalBytes }]))))
        .catch(() => {});
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [watching]);
  return bytes;
}

const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

/** Download the files a list of rows points to, as a queue that runs by itself. */
export function Download({ s }: { s: Session }) {
  const job = useDownloadJob();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [mode, setMode] = useState<Mode>('few');
  const [few, setFew] = useState(3);
  const [naming, setNaming] = useState<Naming>('site');
  /** null: follow the site's name. Otherwise what you typed. */
  const [ownFolder, setOwnFolder] = useState<string | null>(null);

  useEffect(() => {
    void browser.storage.local.get(PREFS_KEY).then((stored) => {
      const prefs = stored[PREFS_KEY] as Partial<Prefs> | undefined;
      if (!prefs) return;
      if (prefs.mode) setMode(prefs.mode);
      if (prefs.few) setFew(prefs.few);
      if (prefs.naming) setNaming(prefs.naming);
      if (typeof prefs.folder === 'string') setOwnFolder(prefs.folder);
    });
  }, []);

  const { source, visible } = s;
  const host = s.page?.host ?? '';
  const sources = useMemo(() => addressSources(visible), [visible]);
  // Grabbing images means wanting the pictures, even when each one is also a link.
  const preferred = source?.kind === 'preset' && source.id === 'images' ? 'image' : 'url';
  const chosen =
    sources.find((option) => option.from === from) ??
    sources.find((option) => option.from === preferred) ??
    sources[0];
  const plan = useMemo(
    () => (chosen ? planDownloads(visible, chosen.from, naming) : { files: [], without: 0, repeated: 0 }),
    [visible, chosen, naming],
  );

  const title = (
    <h2>
      <span className="step">
        <Icon name="download" size={12} />
      </span>
      Download the files
    </h2>
  );

  if (job) return <Progress job={job} title={title} />;
  if (!source || !chosen) return null;

  const count = plan.files.length;
  if (!open) {
    return (
      <section className="card">
        {title}
        <p className="hint">
          These rows point to {files(chosen.count)}. Save them into a folder as a queue, without clicking each one.
        </p>
        <button className="btn" onClick={() => setOpen(true)}>
          <Icon name="download" /> Set up
        </button>
      </section>
    );
  }

  const folder = ownFolder ?? defaultFolder(host);
  const problem = folderProblem(folder);
  const target = cleanFolder(folder);
  const first = plan.files[0];

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (problem || !count) return;
    const prefs: Prefs = { mode, few, naming, ...(ownFolder === null ? {} : { folder: ownFolder }) };
    void browser.storage.local.set({ [PREFS_KEY]: prefs });
    sendDownloads({
      type: 'downloads',
      action: 'start',
      files: plan.files,
      folder: target,
      atOnce: mode === 'all' ? 0 : mode === 'one' ? 1 : few,
      private: await tabIsPrivate(s.tabId),
    });
  };

  return (
    <section className="card">
      {title}
      <form className="stack" onSubmit={(event) => void start(event)}>
        {sources.length > 1 && (
          <label className="labelled">
            <span>Files</span>
            <select value={chosen.from} onChange={(e) => setFrom(e.target.value)}>
              {sources.map((option) => (
                <option key={option.from} value={option.from}>
                  {option.label} ({option.count})
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="labelled">
          <span>Save into</span>
          <span className="prefix">Downloads/</span>
          <input
            value={folder}
            onChange={(e) => setOwnFolder(e.target.value)}
            placeholder="(Downloads itself)"
            spellCheck={false}
            aria-label="Folder inside Downloads"
          />
        </label>
        {problem ? (
          <p className="error">{problem}</p>
        ) : (
          <p className="hint">
            A folder inside your browser’s Downloads folder. It is made if it does not exist.
            {ownFolder !== null && (
              <>
                {' '}
                <button type="button" className="linkish" onClick={() => setOwnFolder(null)}>
                  Use {defaultFolder(host)}
                </button>
              </>
            )}
          </p>
        )}

        <div className="segmented wide" role="radiogroup" aria-label="How many files at a time">
          {MODES.map((option) => (
            <button
              key={option.mode}
              type="button"
              role="radio"
              aria-checked={mode === option.mode}
              onClick={() => setMode(option.mode)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {mode === 'all' && <p className="hint">Every file starts right away. Good for a handful of small files.</p>}
        {mode === 'few' && (
          <p className="hint at-once">
            <input
              className="number"
              type="number"
              min={2}
              max={10}
              value={few}
              onChange={(e) => setFew(Math.max(2, Math.min(10, Number(e.target.value) || 2)))}
              aria-label="Files at a time"
            />
            files at a time. The next one starts when one is finished.
          </p>
        )}
        {mode === 'one' && <p className="hint">One file after the other, in the order of the list. Kindest to the site.</p>}

        <label className="labelled">
          <span>File names</span>
          <select value={naming} onChange={(e) => setNaming(e.target.value as Naming)}>
            {NAMINGS.map((option) => (
              <option key={option.naming} value={option.naming}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {first && (
          <p className="hint mono" title={`Downloads/${target ? `${target}/` : ''}${first.name}`}>
            {first.name}
          </p>
        )}

        {(plan.without > 0 || plan.repeated > 0) && (
          <p className="hint">
            {plan.without > 0 && `${plan.without} ${plan.without === 1 ? 'row has' : 'rows have'} no address. `}
            {plan.repeated > 0 && `${plan.repeated} ${plan.repeated === 1 ? 'address is' : 'addresses are'} listed twice and fetched once.`}
          </p>
        )}

        <div className="form-buttons">
          <button className="btn primary" disabled={!count || Boolean(problem)}>
            <Icon name="download" /> Download {files(count)}
          </button>
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      </form>
    </section>
  );
}

const STATE_ICON: Record<QueueItem['state'], IconName> = {
  waiting: 'clock',
  active: 'download',
  done: 'check',
  failed: 'x',
  stopped: 'minus',
};

/** The running (or finished) queue. */
function Progress({ job, title }: { job: DownloadJob; title: ReactNode }) {
  const t = tally(job);
  const bytes = useBytes(t.active > 0);
  const where = `Downloads${job.folder ? `/${job.folder}` : ''}`;
  const again = t.failed + t.stopped;
  const lastDone = job.items.findLast((item) => item.state === 'done' && item.downloadId !== undefined);
  const command = (action: 'pause' | 'resume' | 'stop' | 'retry' | 'clear') => sendDownloads({ type: 'downloads', action });

  const note = (item: QueueItem): string => {
    if (item.state === 'failed') return explain(item.error ?? 'FAILED');
    if (item.state === 'stopped') return 'Left out';
    if (item.state !== 'active') return '';
    const progress = item.downloadId === undefined ? undefined : bytes.get(item.downloadId);
    if (!progress) return item.downloadId === undefined ? 'Starting…' : 'Downloading…';
    return progress.total > 0
      ? `${formatBytes(progress.received)} of ${formatBytes(progress.total)}`
      : formatBytes(progress.received);
  };

  return (
    <section className="card">
      {title}
      <div className={`outcome ${!t.finished ? 'wait' : again ? 'warn' : 'good'}`} role="status">
        {!t.finished && (
          <>
            <strong>{job.paused ? 'Paused.' : 'Downloading…'}</strong> {t.done} of {t.total} saved
            {t.failed > 0 && `, ${t.failed} failed`}.
            {job.paused && t.active > 0 && ` ${files(t.active)} under way will finish.`}
          </>
        )}
        {t.finished && !again && (
          <>
            <strong>Done.</strong> {t.total === 1 ? 'The file is' : `All ${t.total} files are`} in {where}.
          </>
        )}
        {t.finished && again > 0 && (
          <>
            <strong>
              {t.done} of {t.total} saved
            </strong>{' '}
            in {where}.{t.failed > 0 && ` ${t.failed} failed.`}
            {t.stopped > 0 && ` ${t.stopped} left out.`}
          </>
        )}
      </div>
      <div className="dl-bar" aria-hidden="true">
        <span style={{ width: `${(100 * (t.total - t.waiting - t.active)) / Math.max(1, t.total)}%` }} />
      </div>

      <ul className="dl-list">
        {job.items.slice(0, SHOWN).map((item, index) => (
          <li key={index} className={item.state} title={item.url}>
            <Icon name={STATE_ICON[item.state]} size={13} />
            <span className="dl-name">{item.name}</span>
            <span className="dl-note">{note(item)}</span>
          </li>
        ))}
      </ul>
      {job.items.length > SHOWN && (
        <p className="hint">
          Showing the first {SHOWN} of {job.items.length}.
        </p>
      )}

      <div className="form-buttons">
        {!t.finished && !job.paused && (
          <button className="btn" onClick={() => command('pause')}>
            Pause
          </button>
        )}
        {!t.finished && job.paused && (
          <button className="btn primary" onClick={() => command('resume')}>
            <Icon name="download" /> Carry on
          </button>
        )}
        {!t.finished && (
          <button className="btn danger" onClick={() => command('stop')}>
            <Icon name="stop" filled /> Stop
          </button>
        )}
        {t.finished && again > 0 && (
          <button className="btn primary" onClick={() => command('retry')}>
            <Icon name="refresh" /> Try {again === 1 ? 'it' : `the ${again}`} again
          </button>
        )}
        {t.finished && lastDone && (
          <button className="btn" onClick={() => showInFolder(lastDone.downloadId!)}>
            Show the folder
          </button>
        )}
        {t.finished && (
          <button className="btn" onClick={() => command('clear')}>
            Close
          </button>
        )}
      </div>
      {!t.finished && <p className="hint">You can close this panel. The queue keeps going until the browser is closed.</p>}
    </section>
  );
}

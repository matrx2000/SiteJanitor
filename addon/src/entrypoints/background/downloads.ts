import { browser } from '#imports';
import {
  type DownloadCommand,
  type DownloadFile,
  type DownloadJob,
  JOB_KEY,
  newJob,
  nextToStart,
  pathOf,
  plainName,
  type Report,
  retryJob,
  settle,
  stopJob,
} from '@/lib/downloads';

/**
 * Runs the download queue. It lives in the background script so a list keeps
 * downloading when the panel is closed.
 *
 * The browser may stop this script whenever it is idle and start it again
 * for the next event, so nothing is kept in variables: the job is stored in
 * the browser's session storage (gone when the browser closes), and every
 * step reads it, changes it and writes it back. The panel only watches it.
 */

async function load(): Promise<DownloadJob | null> {
  const stored = await browser.storage.session.get(JOB_KEY);
  return (stored[JOB_KEY] as DownloadJob | undefined) ?? null;
}

const save = (job: DownloadJob) => browser.storage.session.set({ [JOB_KEY]: job });

/** One step at a time, in the order they were asked for. */
let line: Promise<void> = Promise.resolve();
function inTurn(step: () => Promise<void>): void {
  line = line.then(step).catch((error: unknown) => console.warn('SiteJanitor downloads:', error));
}

const reportOf = async (downloadId: number): Promise<Report | undefined> => {
  const [found] = await browser.downloads.search({ id: downloadId });
  return found && { state: found.state, error: found.error };
};

/** Ask the browser how the files under way are doing. `only`: just that download. */
async function catchUp(job: DownloadJob, only?: number): Promise<void> {
  for (const item of job.items) {
    if (item.state !== 'active' || item.downloadId === undefined) continue;
    if (only !== undefined && item.downloadId !== only) continue;
    settle(item, await reportOf(item.downloadId));
  }
}

const begin = (job: DownloadJob, item: DownloadFile) =>
  browser.downloads.download({
    url: item.url,
    filename: pathOf(job, item),
    saveAs: false,
    conflictAction: 'uniquify',
    // Firefox only: keep a private window's files out of the normal download history.
    ...(import.meta.env.FIREFOX && job.private ? { incognito: true } : {}),
  });

/** Hand the browser as many waiting files as the job allows at once. */
async function startMore(job: DownloadJob): Promise<void> {
  const next = nextToStart(job);
  if (!next.length) return;
  for (const index of next) job.items[index]!.state = 'active';
  await save(job);
  await Promise.all(
    next.map(async (index) => {
      const item = job.items[index]!;
      try {
        try {
          item.downloadId = await begin(job, item);
        } catch (error) {
          // The browser did not like the name: try once more with a plain one.
          if (!/file ?name/i.test(String(error)) || plainName(item.name) === item.name) throw error;
          item.name = plainName(item.name);
          item.downloadId = await begin(job, item);
        }
      } catch (error) {
        item.state = 'failed';
        item.error = error instanceof Error ? error.message : String(error);
      }
    }),
  );
}

/** Catch up with the browser, then keep the queue moving. */
async function advance(only?: number): Promise<void> {
  const job = await load();
  if (!job) return;
  await catchUp(job, only);
  // More than one round: a file can fail to start (a refused address, say), which frees its place.
  while (nextToStart(job).length) await startMore(job);
  await save(job);
}

async function obey(command: DownloadCommand): Promise<void> {
  if (command.action === 'start') {
    const running = await load();
    if (running?.items.some((item) => item.state === 'active' || item.state === 'waiting')) return;
    await save(newJob(command.files, command.folder, command.atOnce, command.private));
  } else if (command.action === 'clear') {
    const job = await load();
    if (job) await cancelActive(job);
    await browser.storage.session.remove(JOB_KEY);
    return;
  } else if (command.action !== 'check') {
    const job = await load();
    if (!job) return;
    if (command.action === 'pause') job.paused = true;
    if (command.action === 'resume') job.paused = false;
    if (command.action === 'retry') retryJob(job);
    if (command.action === 'stop') {
      await cancelActive(job);
      stopJob(job);
    }
    await save(job);
  }
  await advance();
}

/** Cancel what is under way. The browser deletes the unfinished files. */
async function cancelActive(job: DownloadJob): Promise<void> {
  for (const item of job.items) {
    if (item.state === 'active' && item.downloadId !== undefined) {
      await browser.downloads.cancel(item.downloadId).catch(() => {});
    }
  }
}

/** Call once, when the background script starts. */
export function runDownloadQueue(): void {
  // This script was just (re)started. A file marked as started but without a
  // browser id was cut off in between: put it back in line.
  inTurn(async () => {
    const job = await load();
    if (!job) return;
    for (const item of job.items) {
      if (item.state === 'active' && item.downloadId === undefined) item.state = 'waiting';
    }
    await save(job);
    await advance();
  });

  browser.runtime.onMessage.addListener((message: unknown) => {
    const command = message as DownloadCommand | null;
    if (command?.type === 'downloads') inTurn(() => obey(command));
  });

  // A download finished or broke off: mark it and start the next one.
  browser.downloads.onChanged.addListener((delta) => {
    if (delta.state) inTurn(() => advance(delta.id));
  });
  // Removed from the browser's list while under way.
  browser.downloads.onErased.addListener((downloadId) => inTurn(() => advance(downloadId)));
}

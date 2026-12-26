import type { Row } from './types';

/**
 * The download queue: which files a list of rows points to, what they are
 * called on disk, and which of them may start next. No browser APIs here;
 * the background script (entrypoints/background/downloads.ts) does the work.
 */

// ── Which files ────────────────────────────────────────────────────────────

/** Where a row's file address is read from: "url", "image", or "field:<name>". */
export type AddressFrom = string;

/** How files are named: as the site calls them, after the row's text, or numbered in list order. */
export type Naming = 'site' | 'text' | 'numbered';

export interface DownloadFile {
  url: string;
  /** File name inside the chosen folder. */
  name: string;
}

export const isWebAddress = (value: string) => /^https?:\/\//i.test(value);

export function addressOf(row: Row, from: AddressFrom): string {
  const value =
    from === 'url' ? row.url : from === 'image' ? row.image : (row.fields?.[from.replace(/^field:/, '')] ?? '');
  return isWebAddress(value) ? value : '';
}

/** The columns of these rows that hold web addresses, with how many rows have one. */
export function addressSources(rows: Row[]): { from: AddressFrom; label: string; count: number }[] {
  const names = Object.keys(rows.find((row) => row.fields)?.fields ?? {});
  const all = [
    { from: 'url', label: 'Links' },
    { from: 'image', label: 'Images' },
    ...names.map((name) => ({ from: `field:${name}`, label: `Field "${name}"` })),
  ];
  return all
    .map((source) => ({ ...source, count: rows.filter((row) => addressOf(row, source.from)).length }))
    .filter((source) => source.count > 0);
}

/** Names Windows keeps for itself, whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** One file or folder name that every file system and both browsers accept. */
export function safeName(name: string, limit = 120): string {
  const tidy = name
    .normalize('NFC')
    .replace(/[\s\p{Z}]+/gu, ' ') // every kind of space, tab and line break
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]+/gu, '') // control and invisible characters
    .replace(/[\\/:*?"<>|~]+/g, '_');
  // Cut by characters, not code units, so an emoji is never cut in half.
  const clean = Array.from(tidy).slice(0, limit).join('').replace(/^[ .]+|[ .]+$/g, '');
  return RESERVED.test(clean.split('.')[0] ?? '') ? `_${clean}` : clean;
}

/**
 * The same name in plain ASCII, for the rare name a browser still refuses
 * (each browser has its own, unpublished, list of characters it dislikes).
 */
export const plainName = (name: string) =>
  name.replace(/[^A-Za-z0-9._ ()-]+/g, '_').replace(/^[ .]+|[ .]+$/g, '') || 'file';

/** The file name in an address, decoded and split: "report" + ".pdf" for https://x/files/report.pdf?v=2. */
function nameInAddress(url: string): { stem: string; ext: string } {
  let last = '';
  try {
    last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    last = decodeURIComponent(last);
  } catch {
    // Not an address, or a broken %-escape: keep what we have.
  }
  const match = /^(.+)\.([A-Za-z0-9]{1,8})$/.exec(last);
  return match ? { stem: safeName(match[1]!), ext: `.${match[2]}` } : { stem: safeName(last), ext: '' };
}

/**
 * Which files to fetch for these rows, in list order. Rows without an
 * address are left out, an address is fetched once, and no two files get
 * the same name.
 */
export function planDownloads(
  rows: Row[],
  from: AddressFrom,
  naming: Naming,
): { files: DownloadFile[]; without: number; repeated: number } {
  const wanted: { url: string; text: string }[] = [];
  const seen = new Set<string>();
  let without = 0;
  let repeated = 0;
  for (const row of rows) {
    const url = addressOf(row, from);
    if (!url) without++;
    else if (seen.has(url)) repeated++;
    else {
      seen.add(url);
      wanted.push({ url, text: row.text });
    }
  }

  const digits = Math.max(2, String(wanted.length).length);
  const taken = new Set<string>();
  const files = wanted.map(({ url, text }, index) => {
    const onSite = nameInAddress(url);
    const fromText = safeName(text, 100);
    let stem = naming === 'text' ? fromText || onSite.stem : onSite.stem || fromText;
    stem ||= 'file';
    if (naming === 'numbered') stem = `${String(index + 1).padStart(digits, '0')} ${stem}`;
    // Two files with one name: number the later ones, as a file manager would.
    let name = stem + onSite.ext;
    for (let copy = 2; taken.has(name.toLowerCase()); copy++) name = `${stem} (${copy})${onSite.ext}`;
    taken.add(name.toLowerCase());
    return { url, name };
  });
  return { files, without, repeated };
}

// ── Which folder ───────────────────────────────────────────────────────────

/**
 * Browsers only let an add-on save inside the Downloads folder, so the
 * target is a folder path relative to it: "Videos/Course 1". Returns what
 * is wrong with the typed text, or null.
 */
export function folderProblem(typed: string): string | null {
  const text = typed.trim();
  if (/^([a-z]:|[\\/~])/i.test(text)) {
    return 'Type a folder inside Downloads, like Videos/Course 1. Browsers do not let add-ons save anywhere else.';
  }
  if (text.split(/[\\/]/).some((part) => part.trim() === '..')) return 'The folder cannot contain "..".';
  return null;
}

/** The typed folder as a clean relative path with forward slashes. "" means Downloads itself. */
export function cleanFolder(typed: string): string {
  return typed
    .split(/[\\/]/)
    .map((part) => safeName(part, 80))
    .filter((part) => part && part !== '..')
    .join('/');
}

export const defaultFolder = (host: string) => cleanFolder(`SiteJanitor/${host.replace(/^www\./, '') || 'files'}`);

// ── The queue ──────────────────────────────────────────────────────────────

/**
 * waiting: not started. active: handed to the browser. done: on disk.
 * failed: the browser gave up on it. stopped: left out, or cut short, when the queue was stopped.
 */
export type ItemState = 'waiting' | 'active' | 'done' | 'failed' | 'stopped';

export interface QueueItem extends DownloadFile {
  state: ItemState;
  /** The browser's id for the download, once it has one. */
  downloadId?: number;
  /** Why it failed, in the browser's words (see `explain`). */
  error?: string;
}

/** One list of files being downloaded. There is at most one at a time. */
export interface DownloadJob {
  /** Folder inside Downloads, "" for Downloads itself. */
  folder: string;
  /** How many files may download at the same time. 0 = all of them. */
  atOnce: number;
  /** No new file starts while paused. Files already under way finish. */
  paused: boolean;
  /** Started from a private window: keep the files out of the normal download history. */
  private: boolean;
  items: QueueItem[];
}

/** Where the job is kept: the browser's session storage, which the panel watches. */
export const JOB_KEY = 'downloadJob';

/** What the panel asks of the background script. */
export type DownloadCommand = { type: 'downloads' } & (
  | { action: 'start'; files: DownloadFile[]; folder: string; atOnce: number; private: boolean }
  | { action: 'pause' | 'resume' | 'stop' | 'retry' | 'clear' | 'check' }
);

export function newJob(files: DownloadFile[], folder: string, atOnce: number, isPrivate: boolean): DownloadJob {
  return {
    folder: cleanFolder(folder),
    atOnce: Math.max(0, Math.floor(atOnce) || 0),
    paused: false,
    private: isPrivate,
    items: files.map((file) => ({ url: file.url, name: file.name, state: 'waiting' })),
  };
}

export const pathOf = (job: DownloadJob, item: DownloadFile) => (job.folder ? `${job.folder}/${item.name}` : item.name);

/** Positions of the waiting files that may start now, in list order. */
export function nextToStart(job: DownloadJob): number[] {
  if (job.paused) return [];
  const active = job.items.filter((item) => item.state === 'active').length;
  let room = job.atOnce > 0 ? job.atOnce - active : Infinity;
  const next: number[] = [];
  for (let index = 0; index < job.items.length && room > 0; index++) {
    if (job.items[index]!.state === 'waiting') {
      next.push(index);
      room--;
    }
  }
  return next;
}

export function tally(job: DownloadJob) {
  const count = (state: ItemState) => job.items.filter((item) => item.state === state).length;
  const waiting = count('waiting');
  const active = count('active');
  return {
    total: job.items.length,
    waiting,
    active,
    done: count('done'),
    failed: count('failed'),
    stopped: count('stopped'),
    /** Nothing under way and nothing left to start. */
    finished: waiting + active === 0,
  };
}

/** What the browser reports about a download: its state and, if it broke off, why. */
export interface Report {
  state: 'in_progress' | 'interrupted' | 'complete';
  error?: string;
}

/** Bring an active item in line with the browser. `undefined`: the browser no longer knows it. */
export function settle(item: QueueItem, report: Report | undefined): void {
  if (item.state !== 'active') return;
  if (!report) {
    item.state = 'failed';
    item.error = 'REMOVED';
  } else if (report.state === 'complete') {
    item.state = 'done';
  } else if (report.state === 'interrupted') {
    item.state = 'failed';
    item.error = report.error || 'FAILED';
  }
}

/**
 * Stop: everything not yet on disk is marked as left out. The caller cancels
 * the files that were under way.
 */
export function stopJob(job: DownloadJob): void {
  job.paused = false;
  for (const item of job.items) {
    if (item.state === 'waiting' || item.state === 'active') item.state = 'stopped';
  }
}

/** Put the failed and left-out files back in line. */
export function retryJob(job: DownloadJob): void {
  job.paused = false;
  for (const item of job.items) {
    if (item.state === 'failed' || item.state === 'stopped') {
      item.state = 'waiting';
      delete item.error;
      delete item.downloadId;
    }
  }
}

/** A browser's reason for a failed download, in plain words. */
export function explain(reason: string): string {
  const code = reason.toUpperCase();
  if (code.includes('USER_CANCELED') || code.includes('CANCELED')) return 'Cancelled';
  if (code === 'REMOVED') return 'Removed from the browser’s download list';
  if (code.includes('SERVER_UNAUTHORIZED') || code.includes('SERVER_FORBIDDEN')) {
    return 'The site refused. It may need you to be signed in.';
  }
  if (code.includes('SERVER_BAD_CONTENT')) return 'Not found on the site';
  if (code.includes('SERVER_')) return 'The site answered with an error';
  if (code.includes('NETWORK_')) return 'Network problem';
  if (code.includes('FILE_NO_SPACE')) return 'The disk is full';
  if (code.includes('FILE_NAME_TOO_LONG')) return 'The file name is too long';
  if (code.includes('FILE_')) return 'The file could not be written';
  if (code.includes('ILLEGAL CHARACTERS') || code.includes('INVALID FILENAME')) {
    return 'The browser did not accept the file or folder name';
  }
  if (code.includes('INVALID URL') || code.includes('NOT A VALID URL')) return 'Not an address the browser can download';
  return reason === 'FAILED' ? 'Failed' : reason;
}

import { describe, expect, it } from 'vitest';
import {
  addressSources,
  cleanFolder,
  defaultFolder,
  explain,
  folderProblem,
  newJob,
  nextToStart,
  pathOf,
  plainName,
  planDownloads,
  retryJob,
  safeName,
  settle,
  stopJob,
  tally,
} from '../src/lib/downloads';
import type { Row } from '../src/lib/types';

const row = (id: number, text: string, url = '', image = '', fields?: Record<string, string>): Row => ({
  id,
  text,
  url,
  image,
  key: String(id),
  ...(fields ? { fields } : {}),
});

describe('which files', () => {
  const rows = [
    row(0, 'Annual report 2025', 'https://x.test/files/report%202025.pdf?v=3'),
    row(1, 'Same again', 'https://x.test/files/report%202025.pdf?v=3'),
    row(2, 'No link here'),
    row(3, 'Mail us', 'mailto:someone@x.test'),
    row(4, 'Minutes: March/April', 'https://x.test/get?id=7'),
    row(5, 'Other report', 'https://x.test/archive/Report%202025.pdf'),
  ];

  it('offers the columns that hold web addresses, with counts', () => {
    const mixed = [
      row(0, 'a', 'https://x.test/a', 'https://x.test/a.png', { video: 'https://x.test/a.mp4', price: '12' }),
      row(1, 'b', '', 'data:image/png;base64,AAAA', { video: '', price: '9' }),
    ];
    expect(addressSources(mixed)).toEqual([
      { from: 'url', label: 'Links', count: 1 },
      { from: 'image', label: 'Images', count: 1 },
      { from: 'field:video', label: 'Field "video"', count: 1 },
    ]);
    expect(addressSources([row(0, 'just text')])).toEqual([]);
  });

  it('leaves out rows without a web address and fetches an address once', () => {
    const plan = planDownloads(rows, 'url', 'site');
    expect(plan.without).toBe(2);
    expect(plan.repeated).toBe(1);
    expect(plan.files.map((f) => f.url)).toEqual([
      'https://x.test/files/report%202025.pdf?v=3',
      'https://x.test/get?id=7',
      'https://x.test/archive/Report%202025.pdf',
    ]);
  });

  it('names files as the site does, never giving two files one name', () => {
    expect(planDownloads(rows, 'url', 'site').files.map((f) => f.name)).toEqual([
      'report 2025.pdf',
      'get',
      'Report 2025 (2).pdf', // differs only in case: the same file on Windows and macOS
    ]);
  });

  it('names files after the row text, keeping the extension from the address', () => {
    expect(planDownloads(rows, 'url', 'text').files.map((f) => f.name)).toEqual([
      'Annual report 2025.pdf',
      'Minutes_ March_April',
      'Other report.pdf',
    ]);
  });

  it('numbers files in list order', () => {
    expect(planDownloads(rows, 'url', 'numbered').files.map((f) => f.name)).toEqual([
      '01 report 2025.pdf',
      '02 get',
      '03 Report 2025.pdf',
    ]);
    const many = Array.from({ length: 120 }, (_, i) => row(i, `t${i}`, `https://x.test/f${i}.mp4`));
    expect(planDownloads(many, 'url', 'numbered').files[6]!.name).toBe('007 f6.mp4');
  });

  it('falls back to the row text, then to "file", when the address has no name', () => {
    const plan = planDownloads([row(0, 'Home page', 'https://x.test/'), row(1, '', 'https://y.test')], 'url', 'site');
    expect(plan.files.map((f) => f.name)).toEqual(['Home page', 'file']);
  });

  it('reads addresses from a field or from the image', () => {
    const media = [row(0, 'Clip', 'https://x.test/watch/1', 'https://x.test/thumb.jpg', { src: 'https://cdn.test/clip.mp4' })];
    expect(planDownloads(media, 'field:src', 'site').files).toEqual([{ url: 'https://cdn.test/clip.mp4', name: 'clip.mp4' }]);
    expect(planDownloads(media, 'image', 'site').files[0]!.name).toBe('thumb.jpg');
  });
});

describe('names and folders', () => {
  it('makes names safe on every file system', () => {
    expect(safeName('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(safeName('  ..hidden.  ')).toBe('hidden');
    expect(safeName('zero\u200bwidth\u00a0and\ttabs')).toBe('zerowidth and tabs');
    expect(safeName('CON.txt')).toBe('_CON.txt');
    expect(safeName('Übersicht 2025 – Größe')).toBe('Übersicht 2025 – Größe');
    expect(Array.from(safeName('😀'.repeat(200))).length).toBe(120);
    expect(plainName('Übersicht – 1.pdf')).toBe('_bersicht _ 1.pdf');
  });

  it('accepts only folders inside Downloads', () => {
    expect(folderProblem('Videos/Course 1')).toBeNull();
    expect(folderProblem('')).toBeNull();
    expect(folderProblem('C:\\Users\\me\\Videos')).toMatch(/inside Downloads/);
    expect(folderProblem('/home/me/videos')).toMatch(/inside Downloads/);
    expect(folderProblem('~/videos')).toMatch(/inside Downloads/);
    expect(folderProblem('a/../b')).toMatch(/\.\./);
  });

  it('cleans the folder into a relative path', () => {
    expect(cleanFolder(' Videos \\ Course: 1 / ')).toBe('Videos/Course_ 1');
    expect(cleanFolder('a//b/./c')).toBe('a/b/c');
    expect(cleanFolder('')).toBe('');
    expect(defaultFolder('www.shop.example')).toBe('SiteJanitor/shop.example');
    expect(defaultFolder('')).toBe('SiteJanitor/files');
  });
});

describe('the queue', () => {
  const list = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://x.test/${i}.pdf`, name: `${i}.pdf` }));
  /** Start what may start, as the background script would. */
  const start = (job: ReturnType<typeof newJob>) => {
    const next = nextToStart(job);
    next.forEach((index) => Object.assign(job.items[index]!, { state: 'active', downloadId: 100 + index }));
    return next;
  };

  it('starts everything at once, a few at a time, or one by one', () => {
    expect(start(newJob(list(5), 'f', 0, false))).toEqual([0, 1, 2, 3, 4]);
    expect(start(newJob(list(5), 'f', 2, false))).toEqual([0, 1]);
    expect(start(newJob(list(5), 'f', 1, false))).toEqual([0]);
  });

  it('starts the next file when one finishes or fails, in list order', () => {
    const job = newJob(list(4), 'f', 2, false);
    start(job);
    expect(start(job)).toEqual([]); // both places taken
    settle(job.items[1]!, { state: 'complete' });
    expect(start(job)).toEqual([2]);
    settle(job.items[0]!, { state: 'interrupted', error: 'NETWORK_FAILED' });
    expect(start(job)).toEqual([3]);
    settle(job.items[2]!, { state: 'in_progress' }); // still going: nothing changes
    expect(job.items.map((i) => i.state)).toEqual(['failed', 'done', 'active', 'active']);
    expect(job.items[0]!.error).toBe('NETWORK_FAILED');
  });

  it('treats a download the browser no longer knows as failed', () => {
    const job = newJob(list(1), '', 1, false);
    start(job);
    settle(job.items[0]!, undefined);
    expect(job.items[0]).toMatchObject({ state: 'failed', error: 'REMOVED' });
  });

  it('pauses, stops and retries', () => {
    const job = newJob(list(4), 'f', 1, false);
    start(job);
    job.paused = true;
    settle(job.items[0]!, { state: 'complete' });
    expect(start(job)).toEqual([]); // paused: nothing new
    job.paused = false;
    expect(start(job)).toEqual([1]);

    stopJob(job);
    // The browser reports the cancelled file afterwards: it stays "left out", not "failed".
    settle(job.items[1]!, { state: 'interrupted', error: 'USER_CANCELED' });
    expect(job.items.map((i) => i.state)).toEqual(['done', 'stopped', 'stopped', 'stopped']);
    expect(tally(job)).toMatchObject({ total: 4, done: 1, failed: 0, stopped: 3, finished: true });

    retryJob(job);
    expect(job.items.map((i) => i.state)).toEqual(['done', 'waiting', 'waiting', 'waiting']);
    expect(job.items[1]!.error).toBeUndefined();
    expect(tally(job).finished).toBe(false);
    expect(start(job)).toEqual([1]);
  });

  it('builds the path inside Downloads', () => {
    expect(pathOf(newJob([], ' Videos\\Course 1/', 1, false), { url: '', name: 'a.mp4' })).toBe('Videos/Course 1/a.mp4');
    expect(pathOf(newJob([], '', 1, false), { url: '', name: 'a.mp4' })).toBe('a.mp4');
  });

  it('explains failures in plain words', () => {
    expect(explain('SERVER_FORBIDDEN')).toMatch(/signed in/);
    expect(explain('SERVER_BAD_CONTENT')).toBe('Not found on the site');
    expect(explain('NETWORK_TIMEOUT')).toBe('Network problem');
    expect(explain('USER_CANCELED')).toBe('Cancelled');
    expect(explain('FILE_NO_SPACE')).toBe('The disk is full');
    expect(explain('filename must not contain illegal characters')).toMatch(/name/);
    expect(explain('Something new')).toBe('Something new');
  });
});

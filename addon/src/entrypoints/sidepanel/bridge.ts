import { browser } from '#imports';
import { PAGE_CSS } from '@/lib/page-css';
import type { DownloadCommand } from '@/lib/downloads';
import { freezePage, type Frozen, runInPage, type RunResult } from '@/lib/page-script';
import type { PageInfo, ToPage } from '@/lib/types';

/**
 * Everything the side panel asks of the browser lives here, so the rest of
 * the UI never touches extension APIs directly.
 */

/** For development: open sidepanel.html?tabId=123 in a normal tab to drive tab 123. */
let forcedTabId = Number(new URLSearchParams(location.search).get('tabId')) || null;

/** True when the panel is pinned to one tab instead of following the active one. */
export const pinnedToTab = forcedTabId !== null;

export async function activeTabId(): Promise<number | null> {
  if (forcedTabId) return forcedTabId;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

export async function send<R = unknown>(tabId: number, message: ToPage): Promise<R> {
  return (await browser.tabs.sendMessage(tabId, message)) as R;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ping(tabId: number): Promise<PageInfo | null> {
  try {
    return (await send<PageInfo | undefined>(tabId, { type: 'ping' })) ?? null;
  } catch {
    return null;
  }
}

/**
 * Make sure our script is running in the tab and return what page it is on.
 * Returns null when the browser will not let us in: either the user has not
 * clicked the toolbar button on this page, or it is a protected page.
 */
export async function attach(tabId: number): Promise<PageInfo | null> {
  const already = await ping(tabId);
  if (already) return already;
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/content.js'] });
    await browser.scripting.insertCSS({ target: { tabId }, css: PAGE_CSS });
  } catch {
    return null;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const info = await ping(tabId);
    if (info) return info;
    await sleep(40);
  }
  return null;
}

/** How long code that waits for something (a timer, an answer from the network) is waited for. */
const SCRIPT_PATIENCE = 8000;

/**
 * Run a function inside the page's own world, where the page's JavaScript
 * lives. Undefined when the browser does not let it in.
 */
async function inPage<A extends unknown[], R>(tabId: number, func: (...args: A) => R, args: A): Promise<Awaited<R> | undefined> {
  try {
    const [done] = await browser.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: func as never, args: args as never });
    return (done?.result ?? undefined) as Awaited<R> | undefined;
  } catch {
    return undefined;
  }
}

/** Run JavaScript in the page, as the page itself. Null when the page cannot be reached. */
export async function runScript(tabId: number, code: string, limit: number): Promise<RunResult | null> {
  // The page answers when the code is done; should it never do, this does.
  const gaveUp = sleep(SCRIPT_PATIENCE + 4000).then((): RunResult => ({ ok: true, value: '', logs: [], pending: true }));
  return (await Promise.race([inPage(tabId, runInPage, [code, limit, SCRIPT_PATIENCE]), gaveUp])) ?? null;
}

/** Stop what the page's JavaScript has going. Null when the page cannot be reached. */
export async function freezeScripts(tabId: number): Promise<Frozen | null> {
  return (await inPage(tabId, freezePage, [])) ?? null;
}

/**
 * A picture of what a tab shows of its page, as a data: address. The browser
 * takes it of the page alone: not of its own toolbars or this panel, not of
 * other tabs, and not of the desktop. 'not-front': the tab is not the one in
 * front of its window, so there is nothing of it to take a picture of. Null:
 * the browser would not.
 */
export async function captureTab(tabId: number): Promise<string | 'not-front' | null> {
  let windowId: number;
  try {
    const tab = await browser.tabs.get(tabId);
    if (!tab.active) return 'not-front';
    windowId = tab.windowId;
  } catch {
    return null;
  }
  // The browser takes only so many pictures a second: a second try, a little later.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await browser.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 90 });
    } catch {
      await sleep(700);
    }
  }
  return null;
}

/** True while a tab is loading a page. */
export async function tabLoading(tabId: number): Promise<boolean> {
  try {
    return (await browser.tabs.get(tabId)).status === 'loading';
  } catch {
    return false;
  }
}

/** Open an address in a new tab, in front. Null when the browser would not. */
export async function openTab(url: string): Promise<number | null> {
  try {
    // Pinned to a tab (development): the new tab opens beside that one, and the pin moves to it,
    // as the real panel moves on to the tab that comes to the front.
    const beside = forcedTabId ? { windowId: (await browser.tabs.get(forcedTabId)).windowId } : {};
    const id = (await browser.tabs.create({ url, active: true, ...beside })).id ?? null;
    if (forcedTabId && id !== null) forcedTabId = id;
    return id;
  } catch {
    return null;
  }
}

/** Keeps a line open to the page so it can tidy up when the panel goes away. */
export function holdOpen(tabId: number): { disconnect(): void } | null {
  try {
    return browser.tabs.connect(tabId, { name: 'sitejanitor' });
  } catch {
    return null;
  }
}

export const copyText = (text: string) => navigator.clipboard.writeText(text);

/** Folder inside the browser's Downloads folder where exports are saved. */
export const EXPORT_FOLDER = 'SiteJanitor';

export async function saveFile(name: string, text: string, mime: string): Promise<string> {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const filename = `${EXPORT_FOLDER}/${name}`;
  try {
    await browser.downloads.download({ url, filename, saveAs: false, conflictAction: 'uniquify' });
  } finally {
    // The browser reads the file after download() returns; give it time.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return filename;
}

/** Tell the background script, which runs the download queue, what to do with it. */
export const sendDownloads = (command: DownloadCommand): void =>
  void browser.runtime.sendMessage(command).catch(() => {});

/** True when the tab belongs to a private (incognito) window. */
export async function tabIsPrivate(tabId: number | null): Promise<boolean> {
  if (tabId === null) return false;
  try {
    return (await browser.tabs.get(tabId)).incognito;
  } catch {
    return false;
  }
}

/** Open the folder a finished download is in, with the file selected. */
export function showInFolder(downloadId: number): void {
  try {
    void Promise.resolve(browser.downloads.show(downloadId)).catch(() => {});
  } catch {
    // The file was moved or deleted: nothing to show.
  }
}

/**
 * Open the guide that comes with the add-on (entrypoints/help) in a normal tab,
 * at one of its parts if `part` names one, e.g. "fields".
 */
export const openHelp = (part = '') =>
  browser.tabs.create({ url: browser.runtime.getURL('/help.html') + (part ? `#${part}` : '') }).catch(() => {});

// ── Reaching a model server ─────────────────────────────────────────────────

/** Everything at an address's host, the way the browser grants access: "http://localhost/*". */
function originPattern(address: string): string | null {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.hostname}/*`;
  } catch {
    return null;
  }
}

/**
 * Ask the browser for access to one address: the model server's. With it, the
 * panel may read that server's answers even when the server does not say so
 * itself (most local ones do not). Must be called straight from a click.
 */
export function requestOrigin(address: string): Promise<boolean> {
  const pattern = originPattern(address);
  if (!pattern) return Promise.resolve(false);
  return browser.permissions.request({ origins: [pattern] }).catch(() => false);
}

/**
 * The sites of these addresses that SiteJanitor may not see by itself yet, as
 * the patterns the browser grants access by. The access that comes with the
 * toolbar button does not count: it ends as soon as the tab loads another
 * page, which is just what a click of the assistant can bring about.
 */
export async function originsMissing(addresses: string[]): Promise<string[]> {
  const patterns = new Set<string>();
  for (const address of addresses) {
    const pattern = originPattern(address);
    if (pattern && /^https?:/.test(pattern)) patterns.add(pattern);
  }
  const missing: string[] = [];
  for (const pattern of patterns) {
    try {
      if (!(await browser.permissions.contains({ origins: [pattern] }))) missing.push(pattern);
    } catch {
      // Not a site the browser gives access to.
    }
  }
  return missing;
}

/** Ask the browser for access to these sites (patterns from originsMissing), in one question. Must be called straight from a click. */
export function requestOrigins(patterns: string[]): Promise<boolean> {
  if (!patterns.length) return Promise.resolve(true);
  return browser.permissions.request({ origins: patterns }).catch(() => false);
}

const MODEL_RULE = 1;

/**
 * Ollama turns away any request that says it comes from a browser extension:
 * it checks the request's Origin header against a short list. So for requests
 * from this add-on's own pages to the model's address, and only those, that
 * header is left out. Web pages are not affected: what they send to the same
 * address keeps its Origin, and Ollama keeps turning them away.
 *
 * `address` null takes the rule away again.
 */
export async function passAsLocal(address: string | null): Promise<void> {
  try {
    const rule = address && {
      id: MODEL_RULE,
      priority: 1,
      condition: {
        urlFilter: `|${new URL(address).origin}/`,
        initiatorDomains: [location.hostname],
        resourceTypes: ['xmlhttprequest'],
      },
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
    };
    await browser.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [MODEL_RULE],
      addRules: rule ? [rule as never] : [],
    });
  } catch {
    // Not available, or refused: a server that checks the Origin then says so itself.
  }
}

const ALL_SITES = { origins: ['<all_urls>'] };

export const hasAllSites = () => browser.permissions.contains(ALL_SITES).catch(() => false);
export const requestAllSites = () => browser.permissions.request(ALL_SITES).catch(() => false);
export const removeAllSites = () => browser.permissions.remove(ALL_SITES).catch(() => false);

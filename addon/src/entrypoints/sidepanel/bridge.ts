import { browser } from '#imports';
import { attach, captureTab, freezeScripts, runScript, send, tabLoading } from '@/browser/tab';
import type { DownloadCommand } from '@/lib/downloads';

/**
 * Everything the side panel asks of the browser lives here, so the rest of
 * the UI never touches extension APIs directly.
 */

/** For development: open sidepanel.html?tabId=123 in a normal tab to drive tab 123. */
let forcedTabId = Number(new URLSearchParams(location.search).get('tabId')) || null;

/** True when the panel is pinned to one tab instead of following the active one. */
export const pinnedToTab = forcedTabId !== null;

/**
 * The tab the panel stays on while the assistant is working in it, whichever
 * tab is in front: so that you can look at other tabs meanwhile. Null: the
 * panel follows the tab in front.
 */
let heldTabId: number | null = null;

export const heldTab = () => heldTabId;
export function holdTab(tabId: number | null): void {
  heldTabId = tabId;
}

/** The tab in front of the panel's window. */
export async function frontTabId(): Promise<number | null> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab?.id ?? null;
  } catch {
    return null;
  }
}

/** The tab the panel works with: the one it is held on, or else the one in front. */
export async function activeTabId(): Promise<number | null> {
  if (forcedTabId) return forcedTabId;
  if (heldTabId !== null) return heldTabId;
  return frontTabId();
}

/** Bring a tab to the front of its window. */
export const showTab = (tabId: number) => void browser.tabs.update(tabId, { active: true }).catch(() => {});

// What is asked of one tab lives in browser/tab.ts, where the background script uses it too.
export { attach, captureTab, freezeScripts, runScript, send, tabLoading };

/** Open an address in a new tab, in front. Null when the browser would not. */
export async function openTab(url: string): Promise<number | null> {
  try {
    // Pinned to a tab (development): the new tab opens beside that one, and the pin moves to it,
    // as the real panel moves on to the tab that comes to the front.
    const beside = forcedTabId ? { windowId: (await browser.tabs.get(forcedTabId)).windowId } : {};
    // The assistant is working in a tab that is not in front: you are looking at another one, and stay there.
    const behind = heldTabId !== null && (await frontTabId()) !== heldTabId;
    const id = (await browser.tabs.create({ url, active: !behind, ...beside })).id ?? null;
    if (forcedTabId && id !== null) forcedTabId = id;
    // The assistant carries on in the tab it opened.
    if (heldTabId !== null && id !== null) heldTabId = id;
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

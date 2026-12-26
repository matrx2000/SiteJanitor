import { browser } from '#imports';
import { PAGE_CSS } from '@/lib/page-css';
import { freezePage, type Frozen, runInPage, type RunResult } from '@/lib/page-script';
import type { PageInfo, ToPage } from '@/lib/types';

/**
 * What is asked of one tab, whoever asks: the side panel (sidepanel/bridge.ts)
 * or the background script in OpenCode mode (background/opencode.ts). Nothing
 * here knows which tab is "the current one": every function is told its tab.
 */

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
 * Returns null when the browser will not let us in: either SiteJanitor has no
 * access to this page, or it is a protected page.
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

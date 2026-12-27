import { browser } from '#imports';
import { attach, captureTab, runScript, send } from '@/browser/tab';
import { fitInside, toBase64 } from '@/lib/attachments';
import { type LinkStatus, readSettings, SETTINGS_KEY, STATUS_KEY } from '@/lib/opencode';
import { createActions, type Hands, type Picture, type TabFacts, timeNeeded } from '@/lib/opencode-actions';
import { createLink } from '@/lib/opencode-link';
import { engineOf, readSearch } from '@/lib/web';

/**
 * OpenCode mode in the background script (see lib/opencode.ts): the line to
 * OpenCode, and the browser's part of what is carried out over it.
 *
 * Off unless the user switches it on in the Settings. While it is off, all
 * this does is read that setting once.
 *
 * What OpenCode opens lives in a window of its own. Only the tabs of that
 * window are ever read, clicked or closed here: never the user's own.
 */

/** Where the id of OpenCode's window is kept, for as long as the browser runs. */
const WINDOW_KEY = 'opencodeWindow';
/** The search engine the user chose (sidepanel/search.ts keeps it). */
const SEARCH_KEY = 'assistantSearch';

const ALL_SITES = { origins: ['<all_urls>'] };

async function ownWindow(): Promise<number | null> {
  try {
    const stored = await browser.storage.session.get(WINDOW_KEY);
    const id = stored[WINDOW_KEY] as number | undefined;
    if (typeof id !== 'number') return null;
    await browser.windows.get(id);
    return id;
  } catch {
    // The window was closed.
    return null;
  }
}

/** A picture as the browser took it (a data: address), made no larger than `maxSide` on its longer side. */
async function shrink(dataUrl: string, maxSide: number): Promise<Picture> {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  try {
    const size = fitInside(bitmap.width, bitmap.height, maxSide);
    // A canvas that needs no page: the background script of Chrome has none.
    const canvas = new OffscreenCanvas(size.width, size.height);
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('no canvas');
    pen.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    return { mime: 'image/jpeg', data: toBase64(new Uint8Array(await blob.arrayBuffer())), ...size };
  } finally {
    bitmap.close();
  }
}

const hands: Hands = {
  about: () => ({ browser: import.meta.env.FIREFOX ? 'firefox' : 'chrome', addon: browser.runtime.getManifest().version }),

  allSites: () => browser.permissions.contains(ALL_SITES).catch(() => false),

  async maySee(url) {
    try {
      const { protocol, hostname } = new URL(url);
      return await browser.permissions.contains({ origins: [`${protocol}//${hostname}/*`] });
    } catch {
      return false;
    }
  },

  async tabs() {
    const windowId = await ownWindow();
    if (windowId === null) return [];
    try {
      const tabs = await browser.tabs.query({ windowId });
      return tabs
        .filter((tab) => tab.id !== undefined)
        .map((tab): TabFacts => ({ id: tab.id!, url: tab.url ?? '', title: tab.title ?? '', active: tab.active, loading: tab.status === 'loading' }));
    } catch {
      return [];
    }
  },

  async open(url) {
    try {
      const windowId = await ownWindow();
      if (windowId !== null) return (await browser.tabs.create({ windowId, url, active: true })).id ?? null;
      // A window of OpenCode's own. It is not to take the keyboard away from where the user is typing; not every browser can open one that way.
      const made = await browser.windows.create({ url, focused: false }).catch(() => browser.windows.create({ url }));
      if (made?.id === undefined) return null;
      await browser.storage.session.set({ [WINDOW_KEY]: made.id });
      return made.tabs?.[0]?.id ?? (await browser.tabs.query({ windowId: made.id }))[0]?.id ?? null;
    } catch {
      return null;
    }
  },

  async load(tabId, url) {
    try {
      await browser.tabs.update(tabId, { url });
      return true;
    } catch {
      return false;
    }
  },

  async close(tabId) {
    await browser.tabs.remove(tabId).catch(() => {});
  },

  async show(tabId, attention) {
    try {
      const tab = await browser.tabs.update(tabId, { active: true });
      if (attention && tab?.windowId !== undefined) await browser.windows.update(tab.windowId, { drawAttention: true });
    } catch {
      // The tab is gone, or the browser does not flag windows.
    }
  },

  attach,

  async ask<R>(tabId: number, message: Parameters<typeof send>[1]) {
    try {
      return ((await send<R | undefined>(tabId, message)) ?? null) as R | null;
    } catch {
      return null;
    }
  },

  runScript,

  async picture(tabId, maxSide) {
    // The tab has just been brought to the front of its window: give it a moment to be drawn.
    await new Promise((resolve) => setTimeout(resolve, 200));
    const taken = await captureTab(tabId);
    if (!taken || taken === 'not-front') return null;
    try {
      return await shrink(taken, maxSide);
    } catch {
      return null;
    }
  },

  async engine() {
    const stored = await browser.storage.local.get(SEARCH_KEY).catch(() => ({}) as Record<string, unknown>);
    return engineOf(readSearch(stored[SEARCH_KEY]));
  },
};

/** Call once, when the background script starts. */
export function runOpenCode(): void {
  const link = createLink({
    open: (address) => new WebSocket(address) as never,
    run: createActions(hands),
    needs: timeNeeded,
    // What the connection is doing, for the Settings tab to show.
    report: (status: LinkStatus) => void browser.storage.session.set({ [STATUS_KEY]: status }).catch(() => {}),
    browser: import.meta.env.FIREFOX ? 'firefox' : 'chrome',
    // The browser puts a background script to sleep when it sits idle; using the browser now and then says it is in use.
    keepAwake: () => void browser.runtime.getPlatformInfo().catch(() => {}),
  });

  const load = () =>
    void browser.storage.local
      .get(SETTINGS_KEY)
      .then((stored) => link.apply(readSettings(stored[SETTINGS_KEY])))
      .catch(() => {});

  load();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) link.apply(readSettings(changes[SETTINGS_KEY].newValue));
  });
  // The browser starts this script for these: so the line is up again after the browser was closed, or the add-on updated.
  browser.runtime.onStartup.addListener(load);
  browser.runtime.onInstalled.addListener(load);
}

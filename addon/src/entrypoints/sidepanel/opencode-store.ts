import { useSyncExternalStore } from 'react';
import { browser } from '#imports';
import { DEFAULT_SETTINGS, type LinkStatus, type OpenCodeSettings, readSettings, SETTINGS_KEY, STATUS_KEY } from '@/lib/opencode';

/**
 * OpenCode mode as the Settings tab sees it (lib/opencode.ts): the settings,
 * which are kept in the browser, and what the connection is doing, which the
 * background script reports. The panel only shows and stores; the connection
 * itself is the background script's (background/opencode.ts).
 */

let settings: OpenCodeSettings = DEFAULT_SETTINGS;
let status: LinkStatus | null = null;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((watcher) => watcher());

void browser.storage.local
  .get(SETTINGS_KEY)
  .then((stored) => {
    settings = readSettings(stored[SETTINGS_KEY]);
    tell();
  })
  .catch(() => {});
void browser.storage.session
  .get(STATUS_KEY)
  .then((stored) => {
    status = (stored[STATUS_KEY] as LinkStatus | undefined) ?? null;
    tell();
  })
  .catch(() => {});

browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) {
    settings = readSettings(changes[SETTINGS_KEY].newValue);
    tell();
  }
  if (area === 'session' && changes[STATUS_KEY]) {
    status = (changes[STATUS_KEY].newValue as LinkStatus | undefined) ?? null;
    tell();
  }
});

/** Keep new settings. The background script hears of it and connects, connects anew, or lets go. */
export function saveOpenCode(next: OpenCodeSettings) {
  settings = next;
  tell();
  void browser.storage.local.set({ [SETTINGS_KEY]: next }).catch(() => {});
}

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export const useOpenCode = () => useSyncExternalStore(subscribe, () => settings);
export const useOpenCodeStatus = () => useSyncExternalStore(subscribe, () => status);

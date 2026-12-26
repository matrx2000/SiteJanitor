import { useSyncExternalStore } from 'react';
import { browser } from '#imports';
import { DEFAULT_SEARCH, engineOf, readSearch, type SearchChoice } from '@/lib/web';

/**
 * The search engine the user chose on the Settings tab (lib/web.ts), as kept
 * in the browser. Until it is read, it is the one the add-on comes with.
 */
const KEY = 'assistantSearch';

let now: SearchChoice = DEFAULT_SEARCH;
const watchers = new Set<() => void>();

function take(stored: unknown) {
  now = readSearch(stored);
  watchers.forEach((watcher) => watcher());
}

void browser.storage.local
  .get(KEY)
  .then((stored) => take(stored[KEY]))
  .catch(() => {});
browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[KEY]) take(changes[KEY].newValue);
});

/** What is chosen right now. */
export const searchNow = () => now;
/** The search engine that is used right now. */
export const engineNow = () => engineOf(now);

export function saveSearch(next: SearchChoice) {
  take(next);
  void browser.storage.local.set({ [KEY]: next }).catch(() => {});
}

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export const useSearch = () => useSyncExternalStore(subscribe, searchNow);

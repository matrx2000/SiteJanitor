import { useSyncExternalStore } from 'react';
import { browser } from '#imports';
import { ASK_EVERYTHING, type AssistantPermissions, readPermissions } from '@/lib/permissions';

/**
 * The assistant's standing permissions (lib/permissions.ts), as kept in the browser. Until they are
 * read, everything is asked about.
 */
const KEY = 'assistantPermissions';

let now: AssistantPermissions = ASK_EVERYTHING;
const watchers = new Set<() => void>();

function take(stored: unknown) {
  now = readPermissions(stored);
  watchers.forEach((watcher) => watcher());
}

void browser.storage.local
  .get(KEY)
  .then((stored) => take(stored[KEY]))
  .catch(() => {});
browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[KEY]) take(changes[KEY].newValue);
});

/** What is set right now. */
export const permissionsNow = () => now;

export function savePermissions(next: AssistantPermissions) {
  take(next);
  void browser.storage.local.set({ [KEY]: next }).catch(() => {});
}

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export const usePermissions = () => useSyncExternalStore(subscribe, permissionsNow);

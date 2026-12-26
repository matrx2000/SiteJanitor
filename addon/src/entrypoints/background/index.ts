import { browser, defineBackground } from '#imports';
import type { Activated } from '@/lib/types';
import { runDownloadQueue } from './downloads';

/**
 * The background script has two jobs. When you click the toolbar button, it
 * opens the side panel. And it runs the download queue (see ./downloads), so
 * a list of files keeps downloading while the panel is closed.
 *
 * The click is also what unlocks the current page for SiteJanitor
 * (the "activeTab" permission). No click, no access.
 */
export default defineBackground(() => {
  runDownloadQueue();

  browser.action.onClicked.addListener((tab) => {
    // Must run directly inside the click handler, or the browser refuses.
    // Firefox calls it a sidebar, Chrome and Edge a side panel.
    const firefoxSidebar = (browser as unknown as { sidebarAction?: { open(): Promise<void> } }).sidebarAction;
    if (firefoxSidebar) {
      void firefoxSidebar.open().catch(() => {});
    } else if (tab.windowId !== undefined) {
      void browser.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }

    // If the panel was already open, let it know this page is now unlocked.
    const message: Activated = { type: 'activated', tabId: tab.id };
    void browser.runtime.sendMessage(message).catch(() => {
      // Nobody listening yet: the panel is still opening and will check itself.
    });
  });
});

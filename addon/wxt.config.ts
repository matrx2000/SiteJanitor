import { defineConfig } from 'wxt';

// One codebase, two browsers. WXT turns this into the right manifest.json
// for Firefox (sidebar_action) and Chrome/Edge (side_panel).
export default defineConfig({
  modules: ['@wxt-dev/module-react'],

  // Source lives in src/. Each browser gets its own ready-to-load folder:
  // builds/firefox and builds/chrome (Edge uses the chrome one).
  srcDir: 'src',
  outDir: 'builds',
  outDirTemplate: '{{browser}}{{modeSuffix}}',

  manifest: ({ browser }) => ({
    name: 'SiteJanitor',
    description: 'Pull clean data out of messy web pages: pick, filter, tidy, export.',

    // Deliberately small. No access to any site until you click the toolbar
    // button on it ("activeTab"). Nothing here talks to the network.
    permissions: ['activeTab', 'scripting', 'storage', 'downloads'],

    // Only requested if you choose "On every site, automatically" in the panel.
    optional_host_permissions: ['<all_urls>'],

    action: {
      default_title: 'SiteJanitor: clean up this page',
      ...(browser === 'firefox' ? { default_area: 'navbar' } : {}),
    },
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+J' },
        description: 'Open SiteJanitor on the current page',
      },
    },

    ...(browser === 'firefox'
      ? {
          // Firefox would otherwise silently turn http:// into https://, which
          // breaks a SiteJanitor server reached by plain http on a VPN or LAN.
          content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
          browser_specific_settings: {
            gecko: {
              id: 'sitejanitor@sitejanitor.local',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : { minimum_chrome_version: '116' }),
  }),
});

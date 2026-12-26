import { defineConfig } from 'wxt';
import { AUTHOR } from './src/lib/about';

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
    // The two browsers want the author written differently: Firefox a name, Chrome an e-mail address.
    author: (browser === 'firefox' ? AUTHOR.name : { email: AUTHOR.email }) as never,

    // Deliberately small. No access to any site until you click the toolbar
    // button on it ("activeTab"). The add-on only talks to the two addresses
    // you give it: your SiteJanitor server, and the model the assistant uses.
    // "declarativeNetRequestWithHostAccess" is for the latter: see passAsLocal
    // in sidepanel/bridge.ts.
    permissions: ['activeTab', 'scripting', 'storage', 'downloads', 'declarativeNetRequestWithHostAccess'],

    // Only requested when you ask for it: "On every site, automatically" in
    // the panel, or the address of the assistant's model when you connect it.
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

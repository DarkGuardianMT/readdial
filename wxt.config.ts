import { defineConfig } from 'wxt';

import { addLicense } from './scripts/license-asset';

const ICONS = { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' };

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  hooks: {
    'build:publicAssets': (_wxt, files) => addLicense(files),
  },
  // Turn off auto-imports so every file shows where its helpers come from.
  // The same modules are also imported by plain Node scripts (eval/), which
  // have no auto-imports.
  imports: false,
  manifest: {
    name: 'ReadDial',
    // The store's summary (docs/store-listing.md); at most 132 characters.
    description:
      'Read Dutch and English pages at your level, A2 to B2, and see what a phrase means in that sentence, in Turkish or English.',
    // Chrome's built-in Translator, used next to the local model, came in
    // Chrome 138 (README: Install). The store offers ReadDial only to that
    // version or newer.
    minimum_chrome_version: '138',
    // storage: settings and the API key, kept in chrome.storage.local.
    // activeTab + scripting: read the current page only after the user clicks
    // the toolbar button; no permanent access to any website.
    // unlimitedStorage: the local model is a download of 1 to 3 GB. Without
    // this, Chrome may throw it away when the disk gets full.
    // identity: "Connect OpenRouter" opens OpenRouter's sign-in in a Chrome
    // window and gets the key back (src/lib/providers/openrouter-connect.ts).
    // It does not give access to the reader's Google account.
    // offscreen: a hidden page that runs the local model while the side panel
    // is closed (src/entrypoints/offscreen); Chrome shows no warning for it.
    // declarativeNetRequestWithHostAccess: "Continue with ChatGPT". While the
    // reader signs in, and only in the sign-in tab, the 127.0.0.1 address
    // OpenAI sends the browser back to opens ReadDial's own page instead
    // (src/lib/providers/chatgpt-connect.ts). Chrome shows no warning for it,
    // and it works only on addresses the reader gave access to.
    // (sidePanel is added automatically because a sidepanel entrypoint exists.)
    permissions: [
      'storage',
      'activeTab',
      'scripting',
      'unlimitedStorage',
      'identity',
      'offscreen',
      'declarativeNetRequestWithHostAccess',
    ],
    // Chrome lets a page lead to an extension page only when it is listed here:
    // the page the reader came from, OpenAI's, and the address the rule replaces.
    // Not every site, or each could find out that ReadDial is installed.
    web_accessible_resources: [
      { resources: ['chatgpt-callback.html'], matches: ['https://auth.openai.com/*', 'http://127.0.0.1/*'] },
    ],
    // The local model runs as WebAssembly, which Chrome blocks by default.
    // Scripts and WebAssembly still only come from the extension itself.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
    // OpenRouter, with the user's own key. OpenAI's addresses are asked for
    // when the reader connects ChatGPT (CHATGPT_ORIGINS).
    host_permissions: ['https://openrouter.ai/*'],
    // Nothing is asked at install time. Only when the user clicks
    // "Read … articles automatically" does Chrome ask for that one site
    // (see src/lib/extract/site-access.ts), or for OpenAI's addresses after
    // "Continue with ChatGPT".
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    // An empty action gives the extension a toolbar button.
    // Clicking it opens the side panel and grants activeTab (see background.ts).
    // Three lines that get shorter: a text made simpler (sources in docs/icon/).
    icons: ICONS,
    action: {
      default_title: 'Open ReadDial',
      default_icon: ICONS,
    },
  },
});

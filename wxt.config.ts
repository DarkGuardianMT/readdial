import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  // Turn off auto-imports so every file shows where its helpers come from.
  // The same modules are also imported by plain Node scripts (eval/), which
  // have no auto-imports.
  imports: false,
  manifest: {
    name: 'ReadDial',
    description: 'Read the web at your level.',
    // storage: settings and the API key, kept in chrome.storage.local.
    // activeTab + scripting: read the current page only after the user clicks
    // the toolbar button; no permanent access to any website.
    // (sidePanel is added automatically because a sidepanel entrypoint exists.)
    permissions: ['storage', 'activeTab', 'scripting'],
    // The only site ReadDial talks to by itself: the cloud provider the user
    // chose, with the user's own key.
    host_permissions: ['https://openrouter.ai/*'],
    // Nothing is asked at install time. Only when the user clicks
    // "Always allow on this site" does Chrome ask for that one site
    // (see src/lib/extract/site-access.ts).
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    // An empty action gives the extension a toolbar button.
    // Clicking it opens the side panel and grants activeTab (see background.ts).
    action: {
      default_title: 'Open ReadDial',
    },
  },
});

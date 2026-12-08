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
    // An empty action gives the extension a toolbar button.
    // Clicking it opens the side panel (see background.ts).
    action: {
      default_title: 'Open ReadDial',
    },
  },
});

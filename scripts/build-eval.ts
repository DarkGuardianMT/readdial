// Builds the extension plus the page that measures the local models
// (eval/page/). Local models need a browser with WebGPU, so they cannot run in
// the Node eval script. The normal build leaves the page and its texts out.
//
// Writes to the same folder as `npm run build`: the extension keeps its id in
// Chrome, and with it the models that were already downloaded.

import { resolve } from 'node:path';
import { build } from 'wxt';

await build({
  hooks: {
    'entrypoints:found': (_wxt, entrypoints) => {
      entrypoints.push({ name: 'eval', inputPath: resolve('eval/page/index.html'), type: 'unlisted-page' });
    },
  },
});

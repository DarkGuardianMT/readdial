// Builds the extension plus the page that measures the local models
// (eval/page/). Local models need a browser with WebGPU, so they cannot run in
// the Node eval script. The normal build leaves the page and its texts out,
// and the libraries of models that are only being measured.
//
// Writes to the same folder as `npm run build`: the extension keeps its id in
// Chrome, and with it the models that were already downloaded.

import { resolve } from 'node:path';
import { build } from 'wxt';

import { CANDIDATE_MODELS } from '../src/lib/local/models';
import { addLicense } from './license-asset';

await build({
  hooks: {
    'entrypoints:found': (_wxt, entrypoints) => {
      entrypoints.push({ name: 'eval', inputPath: resolve('eval/page/index.html'), type: 'unlisted-page' });
    },
    // Replaces the hook in wxt.config.ts, so it adds the license itself.
    'build:publicAssets': (_wxt, files) => {
      addLicense(files);
      for (const { lib } of CANDIDATE_MODELS) {
        files.push({ absoluteSrc: resolve('eval/model-libs', lib.file), relativeDest: `model-libs/${lib.file}` });
      }
    },
  },
});

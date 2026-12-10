// Puts the WebAssembly libraries that run the local models into
// public/model-libs/, so they ship inside the extension instead of being
// loaded from the network. Runs before every build; files that are already
// there with the right hash are left alone.
//
// They come from the WebLLM team's own repository, pinned to one commit, and
// are only accepted when their SHA-256 matches src/lib/local/models.ts.
// They are not committed: that repository does not state a license.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOCAL_MODELS } from '../src/lib/local/models';

const SOURCE =
  'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/146ed9cd4b4062e967b017fd2291f7106b50599f/web-llm-models/v0_2_87/base';
const TARGET = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'model-libs');

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

mkdirSync(TARGET, { recursive: true });
for (const { lib } of LOCAL_MODELS) {
  const path = join(TARGET, lib.file);
  if (existsSync(path) && sha256(readFileSync(path)) === lib.sha256) continue;

  console.log(`Fetching ${lib.file}`);
  const response = await fetch(`${SOURCE}/${lib.file}`);
  if (!response.ok) throw new Error(`Could not fetch ${lib.file}: HTTP ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  const actual = sha256(data);
  if (actual !== lib.sha256) throw new Error(`${lib.file} has an unexpected SHA-256: ${actual}`);
  writeFileSync(path, data);
}

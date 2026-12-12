// Puts the WebAssembly libraries that run the local models into
// public/model-libs/, so they ship inside the extension instead of being
// loaded from the network. Runs before every build; files that are already
// there with the right hash are left alone.
//
// They come from the WebLLM team's own repository, pinned to one commit, and
// are only accepted when their SHA-256 matches src/lib/local/models.ts.
// They are not committed: that repository does not state a license.
//
// With --candidates it also fetches the libraries of models that are only
// measured. Those go to eval/model-libs/, which a normal build does not copy.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANDIDATE_MODELS, LOCAL_MODELS, type LocalModel } from '../src/lib/local/models';

const SOURCE =
  'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/146ed9cd4b4062e967b017fd2291f7106b50599f/web-llm-models/v0_2_87/base';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

async function fetchLibs(models: readonly LocalModel[], target: string): Promise<void> {
  mkdirSync(target, { recursive: true });
  for (const { lib } of models) await fetchLib(lib, join(target, lib.file));
  // A model that is no longer in the list must not ship with the extension.
  const wanted = new Set(models.map(({ lib }) => lib.file));
  for (const file of readdirSync(target)) {
    if (file.endsWith('.wasm') && !wanted.has(file)) {
      console.log(`Removing ${file}: its model is no longer in this list`);
      rmSync(join(target, file));
    }
  }
}

async function fetchLib(lib: LocalModel['lib'], path: string): Promise<void> {
  if (existsSync(path) && sha256(readFileSync(path)) === lib.sha256) return;

  console.log(`Fetching ${lib.file}`);
  const response = await fetch(`${SOURCE}/${lib.file}`);
  if (!response.ok) throw new Error(`Could not fetch ${lib.file}: HTTP ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  const actual = sha256(data);
  if (actual !== lib.sha256) throw new Error(`${lib.file} has an unexpected SHA-256: ${actual}`);
  writeFileSync(path, data);
}

await fetchLibs(LOCAL_MODELS, join(ROOT, 'public', 'model-libs'));
if (process.argv.includes('--candidates')) await fetchLibs(CANDIDATE_MODELS, join(ROOT, 'eval', 'model-libs'));

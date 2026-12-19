// Checks a built extension folder before it is zipped for the Chrome Web
// Store: only what users should get, and everything the store and the
// licenses ask for. Returns what is wrong, in plain sentences; empty is fine.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export interface ExpectedPackage {
  /** The version the package must have (from package.json). */
  version: string;
  /** The model libraries that ship, with their SHA-256 (src/lib/local/models.ts). */
  libs: readonly { file: string; sha256: string }[];
}

/** Files every package must have. */
const REQUIRED = ['manifest.json', 'LICENSE.txt', 'THIRD_PARTY_NOTICES.txt', 'MODEL_LIBRARY_NOTICES.txt', 'icon/128.png'];

function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? allFiles(path) : [path];
  });
}

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

export function checkPackage(dir: string, expected: ExpectedPackage): string[] {
  if (!existsSync(dir)) return [`${dir} does not exist: the build did not run.`];
  const problems: string[] = [];
  const files = allFiles(dir).map((path) => relative(dir, path).replaceAll('\\', '/'));

  for (const file of REQUIRED) if (!files.includes(file)) problems.push(`${file} is missing.`);

  // The page that measures local models, and its texts, are only for development (npm run build:eval).
  for (const file of files) {
    if (/(^|\/)eval[.-]/.test(file)) problems.push(`${file} belongs to the evaluation build, not to the store.`);
    if (file.endsWith('.map')) problems.push(`${file} is a source map; the store package does not need it.`);
  }

  // Exactly the model libraries that ship, with the right bytes: no candidate model's file, whose license is unclear.
  const wanted = new Map(expected.libs.map(({ file, sha256: hash }) => [`model-libs/${file}`, hash]));
  for (const file of files.filter((file) => file.endsWith('.wasm'))) {
    const hash = wanted.get(file);
    if (hash === undefined) problems.push(`${file} is not a model library that ships.`);
    else if (sha256(join(dir, file)) !== hash) problems.push(`${file} has an unexpected SHA-256.`);
  }
  for (const file of wanted.keys()) if (!files.includes(file)) problems.push(`${file} is missing.`);

  if (files.includes('manifest.json')) {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    if (manifest.version !== expected.version) {
      problems.push(`The manifest has version ${String(manifest.version)}, package.json has ${expected.version}.`);
    }
    if (typeof manifest.minimum_chrome_version !== 'string') problems.push('The manifest has no minimum_chrome_version.');
  }
  return problems;
}

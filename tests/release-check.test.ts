import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkPackage } from '../scripts/release-check';

const LIB = 'model.wasm';
const LIB_BYTES = 'wasm bytes';
const expected = {
  version: '0.2.0',
  libs: [{ file: LIB, sha256: createHash('sha256').update(LIB_BYTES).digest('hex') }],
};

let dir: string;

function put(path: string, contents = 'x'): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), contents);
}

/** A package the store may get. */
function goodPackage(): void {
  put('manifest.json', JSON.stringify({ version: '0.2.0', minimum_chrome_version: '138' }));
  put('LICENSE.txt');
  put('THIRD_PARTY_NOTICES.txt');
  put('MODEL_LIBRARY_NOTICES.txt');
  put('icon/128.png');
  put(`model-libs/${LIB}`, LIB_BYTES);
  put('sidepanel.html');
  put('chunks/sidepanel-abc123.js');
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'readdial-release-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('checkPackage', () => {
  it('accepts a package with everything it needs and nothing else', () => {
    goodPackage();
    expect(checkPackage(dir, expected)).toEqual([]);
  });

  it('refuses the evaluation build', () => {
    goodPackage();
    put('eval.html');
    put('chunks/eval-abc123.js');
    expect(checkPackage(dir, expected)).toHaveLength(2);
  });

  it('refuses a model library that does not ship, or has other bytes', () => {
    goodPackage();
    put('model-libs/candidate.wasm');
    put(`model-libs/${LIB}`, 'changed');
    const problems = checkPackage(dir, expected);
    expect(problems.some((problem) => problem.includes('candidate.wasm'))).toBe(true);
    expect(problems.some((problem) => problem.includes('SHA-256'))).toBe(true);
  });

  it('asks for the license, a matching version and a minimum Chrome version', () => {
    goodPackage();
    rmSync(join(dir, 'LICENSE.txt'));
    put('manifest.json', JSON.stringify({ version: '0.1.0' }));
    const problems = checkPackage(dir, expected);
    expect(problems).toEqual([
      'LICENSE.txt is missing.',
      'The manifest has version 0.1.0, package.json has 0.2.0.',
      'The manifest has no minimum_chrome_version.',
    ]);
  });

  it('refuses source maps', () => {
    goodPackage();
    put('chunks/sidepanel-abc123.js.map');
    expect(checkPackage(dir, expected)).toHaveLength(1);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

type Lock = { packages: Record<string, { version?: string; dev?: boolean }> };

describe('THIRD_PARTY_NOTICES.txt', () => {
  // Fails after an update of a package that ships in the extension. Then run
  // scripts/third-party-notices/build.sh (docs/model-libraries.md).
  it('names every npm package that ships, with its version', () => {
    const notices = read('public/THIRD_PARTY_NOTICES.txt');
    const { packages } = JSON.parse(read('package-lock.json')) as Lock;
    // Parts of WXT, which is a development dependency, also end up in the bundle.
    const fromWxt = ['@wxt-dev/browser', '@wxt-dev/storage', 'superlock'];
    const typesOnly = /^(@types|@webgpu)\//;
    const shipped = Object.entries(packages)
      .map(([path, { version, dev }]) => ({ name: path.replace(/^.*node_modules\//, ''), version, dev }))
      .filter(({ name, dev }) => name !== '' && (fromWxt.includes(name) || (!dev && !typesOnly.test(name))));
    expect(shipped.length).toBeGreaterThan(10);
    const missing = shipped.filter(({ name, version }) => !notices.includes(`  ${name} ${version} (`));
    expect(missing).toEqual([]);
  });
});

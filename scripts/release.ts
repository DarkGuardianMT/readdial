// Makes the ZIP to upload to the Chrome Web Store: `npm run release`.
//
// 1. Refuses to run with uncommitted changes, or when this version was
//    released before (a git tag v<version> exists): the store needs a higher
//    version for every upload, so raise "version" in package.json first.
// 2. Type check and tests.
// 3. Builds into .output/release/, so the folder a developer's Chrome loads
//    (.output/chrome-mv3, often the evaluation build) stays as it is.
// 4. Checks the built folder (scripts/release-check.ts) and prints the ZIP's
//    SHA-256, also written next to it, to tell later which file was uploaded.
//
// --allow-dirty skips the check for uncommitted changes, to try the script.

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zip } from 'wxt';

import { LOCAL_MODELS } from '../src/lib/local/models';
import { checkPackage } from './release-check';

const OUT = '.output/release';
const run = (command: string) => execSync(command, { stdio: 'inherit' });
const output = (command: string) => execSync(command, { encoding: 'utf8' }).trim();

function stop(message: string): never {
  console.error(`\nNo release: ${message}`);
  process.exit(1);
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

if (!process.argv.includes('--allow-dirty') && output('git status --porcelain --untracked-files=no') !== '') {
  stop('there are uncommitted changes. Commit them first, so the package matches a commit.');
}
if (output(`git tag --list v${version}`) !== '') {
  stop(`version ${version} was released before (tag v${version}). Raise "version" in package.json.`);
}

run('npm run compile');
run('npm test');
run('npm run fetch:libs');

const zips = await zip({ outDir: OUT });
const problems = checkPackage(join(OUT, 'chrome-mv3'), { version, libs: LOCAL_MODELS.map(({ lib }) => lib) });
if (problems.length > 0) stop(`the package is not right:\n- ${problems.join('\n- ')}`);

const file = zips.find((path) => path.endsWith('.zip'));
if (!file) stop('WXT made no ZIP.');
const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync(`${file}.sha256`, `${hash}  ${file.split(/[\\/]/).pop()}\n`);

console.log(`
Ready to upload: ${file}
Size: ${(statSync(file).size / 1e6).toFixed(2)} MB
SHA-256: ${hash}

After uploading it, mark this commit: git tag v${version}`);

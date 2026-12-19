// ReadDial's own MIT License goes into the extension next to the notices of
// the other software in it, so every copy carries it (LICENSE asks for that).
// Used by wxt.config.ts and by scripts/build-eval.ts, whose own hook would
// otherwise replace the one in the config.

import { fileURLToPath } from 'node:url';
import type { ResolvedPublicFile } from 'wxt';

const LICENSE = fileURLToPath(new URL('../LICENSE', import.meta.url));

export function addLicense(files: ResolvedPublicFile[]): void {
  files.push({ absoluteSrc: LICENSE, relativeDest: 'LICENSE.txt' });
}

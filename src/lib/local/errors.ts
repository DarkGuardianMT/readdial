// Turns what WebLLM, WebGPU and the browser's storage throw into the error
// kinds the rest of ReadDial knows.

import type { ProviderErrorKind } from '../providers/types';
import { uiText } from '../i18n';

export interface LocalError {
  kind: ProviderErrorKind;
  message: string;
}

export function describeLocalError(error: unknown): LocalError {
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  const message = error instanceof Error || error instanceof DOMException ? error.message : String(error);
  const all = `${name} ${message}`;

  if (/quota/i.test(all)) return { kind: 'storage', message: uiText().details.noDiskSpace };
  if (/context ?window/i.test(all)) return { kind: 'bad-response', message: uiText().details.tooLongLocal };
  if (/device.*lost|out of memory|webgpu|shader-?f16|compatible gpu|GPUDevice|initialize runtime/i.test(all)) {
    return { kind: 'device', message };
  }
  if (/network|failed to fetch|cannot fetch|cache\.add/i.test(all)) {
    return { kind: 'network', message: uiText().details.downloadInterrupted };
  }
  return { kind: 'bad-response', message };
}

// Chrome's permission to reach Ollama: this computer's own address, asked when
// the reader clicks "Connect Ollama" and not at install. ChatGPT's sign-in
// uses the same address, so each leaves it alone while the other needs it.

import { browser } from 'wxt/browser';
import { OLLAMA_PERMISSION } from './ollama';

export function hasOllamaAccess(): Promise<boolean> {
  return browser.permissions.contains({ origins: [OLLAMA_PERMISSION] });
}

/** Shows Chrome's own question, once. Call it straight from a click. */
export function requestOllamaAccess(): Promise<boolean> {
  return browser.permissions.request({ origins: [OLLAMA_PERMISSION] });
}

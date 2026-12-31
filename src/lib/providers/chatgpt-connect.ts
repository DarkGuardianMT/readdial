// The browser part of "Continue with ChatGPT". OpenAI sends the browser back
// to http://127.0.0.1:14551/auth/callback, where a desktop program would
// listen. An extension cannot, so while the reader signs in, and only in the
// tab opened for it, a Chrome rule turns that address into ReadDial's own
// page (src/entrypoints/chatgpt-callback) before anything goes to the network.

import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { loadSettings, updateSettings } from '../settings/storage';
import { REDIRECT_URI, SIGN_IN_TTL_MS, SignInError, finishSignIn, startSignIn, type PendingSignIn, type SignInErrorKind } from './chatgpt-auth';
import { keepSignIn, signInIds } from './chatgpt-session';
import { OLLAMA_PERMISSION } from './ollama';

/** Asked for with Chrome's own prompt when the reader connects; not at install time. */
export const CHATGPT_ORIGINS = ['https://auth.openai.com/*', 'https://api.openai.com/*', 'http://127.0.0.1/*'];

const CALLBACK_PAGE = '/chatgpt-callback.html';
const RULE_ID = 1;

/** A sign-in on its way, or how the last one failed. In memory only (storage.session): the secret is worthless afterwards. */
interface SignIn {
  /** reopened: see onSignInTabLoaded. */
  pending?: PendingSignIn & { tabId: number; panelTabId: number | null; reopened?: boolean };
  error?: SignInErrorKind;
}

const signInItem = storage.defineItem<SignIn>('session:chatgptSignIn', { fallback: {} });

export type SignInState = 'idle' | 'waiting' | SignInErrorKind;

const stateOf = (value: SignIn | null, now = Date.now()): SignInState =>
  value?.error ?? (value?.pending && now - value.pending.startedAt < SIGN_IN_TTL_MS ? 'waiting' : 'idle');

export async function loadSignInState(): Promise<SignInState> {
  return stateOf(await signInItem.getValue());
}

export function watchSignInState(callback: (state: SignInState) => void): () => void {
  return signInItem.watch((value) => callback(stateOf(value)));
}

/** Forgets how the last sign-in went. */
export function clearSignIn(): Promise<void> {
  return signInItem.removeValue();
}

/**
 * Opens OpenAI's sign-in page in a new tab. Call it straight from a click:
 * Chrome asks for access to OpenAI's addresses only then. Resolves to false
 * when the reader did not give that. The answer arrives in the callback page;
 * watchSignInState and watchChatGpt tell about it.
 */
export async function openSignIn(panelTabId: number | undefined): Promise<boolean> {
  if (!(await browser.permissions.request({ origins: CHATGPT_ORIGINS }))) return false;
  const before = await signInItem.getValue();
  const { clientId, hostId } = await signInIds();
  const { url, pending } = await startSignIn(clientId, hostId);
  const tab = await browser.tabs.create({ url: 'about:blank' });
  const tabId = tab.id as number;
  await signInItem.setValue({ pending: { ...pending, tabId, panelTabId: panelTabId ?? null } });
  // The page of an earlier try can no longer be used.
  if (before.pending) await browser.tabs.remove(before.pending.tabId).catch(() => {});
  await browser.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: [
      {
        id: RULE_ID,
        action: { type: 'redirect', redirect: { regexSubstitution: `${browser.runtime.getURL(CALLBACK_PAGE)}?\\1` } },
        condition: {
          regexFilter: `^${REDIRECT_URI.replaceAll('.', '\\.')}\\?(.*)$`,
          resourceTypes: ['main_frame'],
          tabIds: [tabId],
        },
      },
    ],
  });
  await browser.tabs.update(tabId, { url });
  return true;
}

/**
 * Runs in the callback page with what OpenAI put behind the address. Resolves
 * to the tab whose side panel asked for the sign-in.
 */
export async function completeSignIn(query: string): Promise<{ error: SignInErrorKind | null; panelTabId: number | null }> {
  const { pending } = await signInItem.getValue();
  await browser.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_ID] });
  let error: SignInErrorKind | null = null;
  try {
    const { clientId, tokens } = await finishSignIn(query, pending ?? null);
    await keepSignIn(clientId, tokens);
    // Here, not in the panel: it may have been closed meanwhile.
    await updateSettings({ provider: 'chatgpt' });
  } catch (cause) {
    error = cause instanceof SignInError ? cause.kind : 'bad-response';
  }
  // The secret is used once: loading the callback page again does nothing. A
  // sign-in that finished before is not turned into a failure by that.
  if (pending) await signInItem.setValue(error ? { error } : {});
  return { error, panelTabId: pending?.panelTabId ?? null };
}

/**
 * Chrome opens an extension page only for the pages the manifest lists, and
 * looks at the page the reader came from. That is OpenAI's, but it can also be
 * the one of a company they sign in with, such as Google. Chrome then shows
 * "blocked" with the callback page's address; opened by ReadDial itself, the
 * same address works. Once: a page that stays blocked is left alone.
 */
export async function onSignInTabLoaded(tabId: number, url: string | undefined): Promise<void> {
  // The page takes its query away as soon as it runs, so one that still has it did not run.
  if (!url?.startsWith(`${browser.runtime.getURL(CALLBACK_PAGE)}?`)) return;
  const { pending } = await signInItem.getValue();
  if (pending?.tabId !== tabId || pending.reopened) return;
  await signInItem.setValue({ pending: { ...pending, reopened: true } });
  await browser.tabs.update(tabId, { url });
}

/** The reader closed the sign-in tab: the panel stops waiting and the rule goes. */
export async function onSignInTabRemoved(tabId: number): Promise<void> {
  const { pending } = await signInItem.getValue();
  if (pending?.tabId !== tabId) return;
  await browser.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_ID] });
  await signInItem.removeValue();
}

/** Takes back the access to OpenAI's addresses, after disconnecting. A reader with a model in Ollama keeps 127.0.0.1. */
export async function dropChatGptAccess(): Promise<void> {
  const { ollamaModel } = await loadSettings();
  const origins = CHATGPT_ORIGINS.filter((origin) => ollamaModel === '' || origin !== OLLAMA_PERMISSION);
  await browser.permissions.remove({ origins }).catch(() => false);
}

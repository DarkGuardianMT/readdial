// The connection with the reader's ChatGPT account: its tokens, kept in
// chrome.storage.local only, apart from the settings (never synced, never
// shown, never logged, sent only to OpenAI).

import { storage } from 'wxt/utils/storage';
import { uiText } from '../i18n';
import { atomically } from '../settings/atomic';
import { connectionEnded, renewTokens, revokeTokens, type Tokens } from './chatgpt-auth';
import { ProviderError } from './types';

interface Account {
  /** Names this installation to OpenAI: a random id, made at the first sign-in. */
  hostId?: string;
  /** Given by OpenAI at the first sign-in; the next one uses it again. */
  clientId?: string;
  /** Missing: not connected. */
  tokens?: Tokens;
  /** When the reader signed in; names this connection without saying anything about it. */
  connectedAt?: number;
  /** OpenAI ended the connection: the reader is asked to sign in again. */
  ended?: boolean;
  /** The reader was told once that their plan is used (OpenAI asks for this). */
  told?: boolean;
}

/** What the rest of ReadDial may know about it: nothing secret. */
export interface ChatGptConnection {
  /** Another one after every sign-in; '' when not connected. */
  id: string;
  /** It was connected, and OpenAI ended it (or the reader did, in ChatGPT's settings). */
  ended: boolean;
  /** Connected for the first time: the reader is to be told once that their plan is used. */
  firstUse: boolean;
}

const accountItem = storage.defineItem<Account>('local:chatgptAccount', { fallback: {} });

const connectionOf = (account: Account | null): ChatGptConnection => ({
  id: account?.tokens ? String(account.connectedAt ?? 0) : '',
  ended: account?.ended === true,
  firstUse: account?.tokens !== undefined && !account.told,
});

export async function loadChatGpt(): Promise<ChatGptConnection> {
  return connectionOf(await accountItem.getValue());
}

export function watchChatGpt(callback: (now: ChatGptConnection, before: ChatGptConnection) => void): () => void {
  return accountItem.watch((now, before) => callback(connectionOf(now), connectionOf(before)));
}

/** The reader saw the note about their plan. */
export function planNoteSeen(): Promise<void> {
  return atomically('chatgptAccount', async () => {
    const account = await accountItem.getValue();
    if (!account.told) await accountItem.setValue({ ...account, told: true });
  });
}

/** The ids a sign-in needs. */
export function signInIds(): Promise<{ clientId: string | undefined; hostId: string }> {
  return atomically('chatgptAccount', async () => {
    const account = await accountItem.getValue();
    const hostId = account.hostId ?? `urn:uuid:${crypto.randomUUID()}`;
    if (!account.hostId) await accountItem.setValue({ ...account, hostId });
    return { clientId: account.clientId, hostId };
  });
}

export function keepSignIn(clientId: string, tokens: Tokens): Promise<void> {
  return atomically('chatgptAccount', async () => {
    const { hostId, told } = await accountItem.getValue();
    await accountItem.setValue({ hostId, told, clientId, tokens, connectedAt: Date.now() });
  });
}

/** A token must still be valid for this long, or it is renewed first. */
const RENEW_BEFORE_MS = 60_000;

/**
 * A valid access token, renewed first when needed. `refused`: the token OpenAI
 * just refused, so it is renewed although its time is not up. One window at a
 * time: two that renew with the same refresh token would end the connection.
 */
export async function accessToken(refused?: string): Promise<string> {
  const usable = (tokens: Tokens | undefined): tokens is Tokens =>
    tokens !== undefined && tokens.accessToken !== refused && tokens.expiresAt > Date.now() + RENEW_BEFORE_MS;
  const { tokens } = await accountItem.getValue();
  if (usable(tokens)) return tokens.accessToken;
  return atomically('chatgptAccount', async () => {
    const account = await accountItem.getValue();
    // Another window may have renewed it while this one waited.
    if (usable(account.tokens)) return account.tokens.accessToken;
    if (!account.tokens || !account.clientId) throw signInAgain();
    let next: Tokens;
    try {
      next = await renewTokens(account.clientId, account.tokens);
    } catch (error) {
      // Only OpenAI's own "it is over" ends the connection, not a lost internet connection.
      if (!connectionEnded(error)) throw new ProviderError('network', uiText().details.couldNotReach('OpenAI'));
      await accountItem.setValue({ hostId: account.hostId, told: account.told, clientId: account.clientId, ended: true });
      throw signInAgain();
    }
    await accountItem.setValue({ ...account, tokens: next });
    return next.accessToken;
  });
}

const signInAgain = () => new ProviderError('sign-in', uiText().errors['sign-in']);

/** Forgets the tokens here, then ends the connection at OpenAI. Resolves to whether OpenAI confirmed it. */
export async function disconnectChatGpt(): Promise<boolean> {
  const before = await atomically('chatgptAccount', async () => {
    const account = await accountItem.getValue();
    await accountItem.setValue({ hostId: account.hostId, told: account.told, clientId: account.clientId });
    return account;
  });
  return before.tokens && before.clientId ? revokeTokens(before.clientId, before.tokens) : true;
}

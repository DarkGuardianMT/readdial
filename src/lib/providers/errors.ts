import { ProviderError } from './types';
import { uiText, type UiText } from '../i18n';
import { CHATGPT_USAGE_URL } from './chatgpt-urls';
import { OPENROUTER_CREDITS_URL } from './openrouter-urls';

/** Where the reader can do something about an error: buy credit, or look at their ChatGPT usage. */
export type ErrorLink = 'credits' | 'usage';

export const ERROR_LINKS: Record<ErrorLink, { url: string; label: (t: UiText) => string }> = {
  credits: { url: OPENROUTER_CREDITS_URL, label: (t) => t.connect.addCredit },
  usage: { url: CHATGPT_USAGE_URL, label: (t) => t.chatgpt.manageUsage },
};

export function errorLink(error: unknown): ErrorLink | undefined {
  if (!(error instanceof ProviderError)) return undefined;
  if (error.kind === 'credits') return 'credits';
  return error.kind === 'plan-limit' ? 'usage' : undefined;
}

/** A plain-language message for the user, plus the provider's own words when useful. */
export function describeProviderError(error: ProviderError): string {
  const base = uiText().errors[error.kind];
  // The details were written in the language of the moment; the same words as the general message add nothing.
  const same = error.message === base || error.message === uiText('en').errors[error.kind];
  const extra = error.message && !same ? ` (${error.message})` : '';
  return `${base}${extra}`;
}

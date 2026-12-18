import type { ProviderError } from './types';
import { uiText } from '../i18n';

/** A plain-language message for the user, plus the provider's own words when useful. */
export function describeProviderError(error: ProviderError): string {
  const base = uiText().errors[error.kind];
  // The details were written in the language of the moment; the same words as the general message add nothing.
  const same = error.message === base || error.message === uiText('en').errors[error.kind];
  const extra = error.message && !same ? ` (${error.message})` : '';
  return `${base}${extra}`;
}

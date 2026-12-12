import { ProviderError, type ProviderErrorKind } from './types';

const MESSAGES: Record<ProviderErrorKind, string> = {
  auth: 'The API key was not accepted. Check that it is correct and still active.',
  credits: 'There are no credits left on this account or key.',
  forbidden: 'The provider refused this request (a key budget or a content rule).',
  'rate-limit': 'Too many requests right now. Wait a moment and try again.',
  timeout: 'The model took too long to answer. Try again.',
  unavailable: 'The model is not available right now. Try again later or pick another model.',
  'bad-request': 'The request was rejected. Check that the model id exists.',
  network: 'Could not reach the provider. Check your internet connection.',
  aborted: 'The request was cancelled.',
  'bad-response': 'The model sent an answer ReadDial could not read.',
  device:
    'The local model could not run on this graphics card. Close other heavy tabs or programs and try again, or pick a smaller or a cloud model in Settings.',
  storage: 'There is not enough free disk space for the local model.',
  elsewhere:
    'The local model is running in another ReadDial window. Two copies do not fit in graphics memory, so only one window can use it at a time.',
  'model-missing': 'The local model is not complete on this device. Download it again; parts that are still here are kept.',
};

/** A plain-language message for the user, plus the provider's own words when useful. */
export function describeProviderError(error: ProviderError): string {
  const base = MESSAGES[error.kind];
  const extra = error.message && error.message !== base ? ` (${error.message})` : '';
  return `${base}${extra}`;
}

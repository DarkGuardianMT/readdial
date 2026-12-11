// The browser part of "Connect OpenRouter": Chrome opens OpenRouter in its own
// window and closes it when OpenRouter sends the browser back to the
// extension's callback address (https://<extension id>.chromiumapp.org/…).

import { browser } from 'wxt/browser';
import { ConnectError, exchangeAuthCode, readAuthCallback, startOpenRouterAuth } from './openrouter-auth';

/** Resolves with a new OpenRouter key that belongs to the reader's account. */
export async function connectOpenRouter(): Promise<string> {
  const request = await startOpenRouterAuth(browser.identity.getRedirectURL('openrouter'));
  let responseUrl: string | undefined;
  try {
    responseUrl = await browser.identity.launchWebAuthFlow({ url: request.url, interactive: true });
  } catch (error) {
    // Chrome says why ("The user did not approve access.") but not in a fixed form.
    throw new ConnectError('cancelled', error instanceof Error ? error.message : String(error));
  }
  return exchangeAuthCode(readAuthCallback(responseUrl, request.state), request.verifier);
}

import { startSocialSignIn } from '@jeeker/api-client';

import { apiBaseUrl } from '../config';

const verifierKey = 'jeeker:oauth-verifier';
const accountKey = 'jeeker:oauth-account';
const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let attempt = 0;
/** The person goes on another way. On a slow connection the answer may still be on its way. */
export function cancelGoogle() { attempt += 1; }

/**
 * Sends the browser to Google. The verifier stays in this tab, so that only it can use the answer.
 * `account`: this signed-in account asked from Settings to add Google.
 */
export async function startGoogle(account?: string) {
  const mine = ++attempt;
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const { url } = await startSocialSignIn({ baseUrl: apiBaseUrl }, challenge);
  if (mine !== attempt) return;
  sessionStorage.setItem(verifierKey, verifier);
  if (account) sessionStorage.setItem(accountKey, account);
  else sessionStorage.removeItem(accountKey);
  window.location.assign(url);
}

/** What came back from Google. It can be read once: the address and the stored verifier are cleared. */
export function readGoogleReturn() {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  window.history.replaceState(null, '', window.location.pathname);
  const verifier = sessionStorage.getItem(verifierKey);
  sessionStorage.removeItem(verifierKey);
  const account = sessionStorage.getItem(accountKey) ?? undefined;
  sessionStorage.removeItem(accountKey);
  const ticket = fragment.get('ticket');
  return { proof: ticket && verifier ? { ticket, verifier } : undefined, cancelled: fragment.get('error') === 'cancelled', account };
}

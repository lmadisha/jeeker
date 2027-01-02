import { exchangeGoogleToken, googleNonce, type SocialProof } from '@jeeker/api-client';
import { requireOptionalNativeModule } from 'expo';

import { apiBaseUrl } from '../config';

// Our own Android piece (`modules/google-sign-in`). null in Expo Go and on the iPhone.
const native = requireOptionalNativeModule<{ signIn(clientId: string, nonce: string): Promise<string | null> }>('GoogleSignIn');
export const hasGoogleSignIn = !!native;

let attempt = 0;
/** The person goes on another way. On a slow connection an answer may still be on its way. */
export function cancelGoogle() { attempt += 1; }

/** Starts an attempt. The function it returns says whether that attempt is still the newest. */
export function newAttempt() {
  const mine = ++attempt;
  return () => mine === attempt;
}

/** Google's answer as the API's ticket. undefined when the attempt is over. */
export async function askGoogle(current: () => boolean, onAnswer: () => void): Promise<SocialProof | 'cancelled' | undefined> {
  const client = { baseUrl: apiBaseUrl };
  const { client_id, nonce, state, verifier } = await googleNonce(client);
  if (!current()) return;
  const idToken = await native!.signIn(client_id, nonce);
  if (!current()) return;
  if (idToken === null) return 'cancelled';
  onAnswer();
  const { ticket } = await exchangeGoogleToken(client, { id_token: idToken, state });
  return current() ? { ticket, verifier } : undefined;
}

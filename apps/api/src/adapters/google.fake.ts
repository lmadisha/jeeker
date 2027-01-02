import { randomBytes } from 'node:crypto';

import { GOOGLE_CALLBACK_PATH, type GoogleAdapter } from './google';

/** What the fake takes from a phone in place of Google's ID token. */
export const fakeIdToken = (nonce: string) => `fixture.${nonce}`;

/** Google for tests and local development: the browser goes straight to the callback. */
export function fakeGoogle(apiOrigin: string, subject = 'fixture-google-account'): GoogleAdapter {
  const codes = new Map<string, string>();
  return {
    clientId: 'fixture-web-client',
    authorize(state, nonce, verifier) {
      const url = new URL(GOOGLE_CALLBACK_PATH, apiOrigin);
      const code = randomBytes(32).toString('base64url');
      codes.set(code, JSON.stringify([nonce, verifier]));
      url.search = new URLSearchParams({ state, code }).toString();
      return url;
    },
    async verify(code, nonce, verifier) {
      const known = codes.get(code);
      codes.delete(code);
      if (known !== JSON.stringify([nonce, verifier])) throw new Error('Invalid authorization code');
      return subject;
    },
    async verifyIdToken(idToken, nonce) {
      if (idToken !== fakeIdToken(nonce)) throw new Error('Invalid ID token');
      return subject;
    },
  };
}

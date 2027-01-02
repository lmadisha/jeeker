import { createHash } from 'node:crypto';

import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface GoogleAdapter {
  /** The website's client. A phone asks Google for a token for it too. */
  readonly clientId: string;
  authorize(state: string, nonce: string, verifier: string): URL;
  /** Google's `sub`. Throws when anything about the answer is wrong. */
  verify(code: string, nonce: string, verifier: string): Promise<string>;
  /** The same for the ID token that Google gave to a phone. */
  verifyIdToken(idToken: string, nonce: string): Promise<string>;
}

export const sha256url = (value: string) => createHash('sha256').update(value).digest('base64url');

/** Registered in Google's console, so it does not change. */
export const GOOGLE_CALLBACK_PATH = '/v1/auth/social/google/callback';

/** A bare origin: https, or http on this computer. */
export function bareOrigin(value = '') {
  const url = URL.parse(value);
  if (!url || url.origin !== url.href.slice(0, -1)) return;
  if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return url;
}

export function createGoogleAdapter(env: NodeJS.ProcessEnv): GoogleAdapter | undefined {
  const origin = bareOrigin(env.OAUTH_API_ORIGIN);
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env;
  if (!origin || !clientId || !clientSecret) return;
  const redirectUri = new URL(GOOGLE_CALLBACK_PATH, origin).href;
  const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 5_000 });

  /** What holds for every ID token, from the website and from a phone. */
  async function checked(idToken: string, nonce: string) {
    const { payload } = await jwtVerify(idToken, keys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: clientId, algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp', 'iat', 'nonce'], maxTokenAge: '10m', clockTolerance: 10,
    });
    const { sub } = payload;
    if (payload.nonce !== nonce || typeof sub !== 'string' || !sub || sub.length > 255) {
      throw new Error('Google identity could not be verified');
    }
    return payload as typeof payload & { sub: string };
  }

  return {
    clientId,
    authorize(state, nonce, verifier) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid', state, nonce,
        code_challenge: sha256url(verifier), code_challenge_method: 'S256',
        // A shared computer always shows the choice of account.
        prompt: 'select_account',
      }).toString();
      return url;
    },
    async verify(code, nonce, verifier) {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
        body: new URLSearchParams({
          client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier,
          redirect_uri: redirectUri, grant_type: 'authorization_code',
        }),
      });
      if (!response.ok) throw new Error('Google rejected the authorization code');
      const { id_token: idToken } = await response.json() as { id_token?: unknown };
      if (typeof idToken !== 'string') throw new Error('Google omitted the ID token');
      const { aud, azp, sub } = await checked(idToken, nonce);
      if ((azp !== undefined && azp !== clientId) || (Array.isArray(aud) && aud.length !== 1 && azp !== clientId)) {
        throw new Error('Google identity could not be verified');
      }
      return sub;
    },
    // `azp` is not compared: on a phone Google puts the Android client there.
    async verifyIdToken(idToken, nonce) {
      const { aud, sub } = await checked(idToken, nonce);
      if (Array.isArray(aud) && aud.length !== 1) throw new Error('Google identity could not be verified');
      return sub;
    },
  };
}

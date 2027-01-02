import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';

import { createGoogleAdapter } from './google';
import { fakeGoogle, fakeIdToken } from './google.fake';

const env = {
  OAUTH_API_ORIGIN: 'https://api.example.test',
  GOOGLE_CLIENT_ID: 'fixture-client',
  GOOGLE_CLIENT_SECRET: 'fixture-secret',
};
let google: Awaited<ReturnType<typeof generateKeyPair>>;
let other: typeof google;
beforeAll(async () => {
  google = await generateKeyPair('RS256');
  other = await generateKeyPair('RS256');
});
afterEach(() => vi.unstubAllGlobals());

const now = Math.floor(Date.now() / 1000);
/** The ID token of the last `answer`, as a phone gets it from Google. */
let sent: string;

async function answer(claims: JWTPayload = {}, key = google.privateKey, status = 200) {
  const idToken = await new SignJWT({
    iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, sub: 'fixture-subject', nonce: 'fixture-nonce',
    iat: now, exp: now + 300, ...claims,
  }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).sign(key);
  const keys = { keys: [{ ...await exportJWK(google.publicKey), kid: 'k1', alg: 'RS256' }] };
  const mock = vi.fn<typeof fetch>(async (url) => String(url).includes('/certs')
    ? Response.json(keys) : Response.json({ id_token: idToken }, { status }));
  vi.stubGlobal('fetch', mock);
  sent = idToken;
  return mock;
}

const verify = () => createGoogleAdapter(env)!.verify('fixture-code', 'fixture-nonce', 'fixture-verifier');
const onPhone = () => createGoogleAdapter(env)!.verifyIdToken(sent, 'fixture-nonce');

test('a good answer returns the number that Google has for the account', async () => {
  const mock = await answer();
  await expect(verify()).resolves.toBe('fixture-subject');
  const [url, options] = mock.mock.calls[0]!;
  expect(String(url)).toBe('https://oauth2.googleapis.com/token');
  expect(options?.signal).toBeInstanceOf(AbortSignal);
  expect(Object.fromEntries(options!.body as URLSearchParams)).toEqual({
    client_id: 'fixture-client', client_secret: 'fixture-secret', code: 'fixture-code', code_verifier: 'fixture-verifier',
    grant_type: 'authorization_code', redirect_uri: 'https://api.example.test/v1/auth/social/google/callback',
  });
});

test.each<[string, JWTPayload]>([
  ['for another app', { aud: 'another-client' }],
  ['for another app as well', { aud: ['fixture-client', 'another-client'] }],
  ['from another issuer', { iss: 'https://accounts.example.test' }],
  ['from the future', { iat: now + 60 }],
  ['that is expired', { iat: now - 300, exp: now - 60 }],
  ['for another sign-in', { nonce: 'another-nonce' }],
  ['without a nonce', { nonce: undefined }],
  ['without an end', { exp: undefined }],
  ['that is an hour old', { iat: now - 3600 }],
  ['without sub', { sub: undefined }],
  ['with a sub that is no text', { sub: 123 as never }],
  ['with an empty sub', { sub: '' }],
  ['with a sub that is too long', { sub: 'x'.repeat(256) }],
])('refuses a token %s', async (_name, claims) => {
  await answer(claims);
  await expect(verify()).rejects.toThrow();
  await expect(onPhone()).rejects.toThrow();
});

test('refuses a token signed with another key', async () => {
  await answer({}, other.privateKey);
  await expect(verify()).rejects.toThrow();
  await expect(onPhone()).rejects.toThrow();
});

test('a good answer on a phone returns the number too, and only Google’s keys are fetched', async () => {
  const mock = await answer({ aud: [env.GOOGLE_CLIENT_ID] });
  expect(createGoogleAdapter(env)!.clientId).toBe('fixture-client');
  await expect(onPhone()).resolves.toBe('fixture-subject');
  expect(mock.mock.calls.map(([url]) => String(url))).toEqual(['https://www.googleapis.com/oauth2/v3/certs']);
});

test('a token handed to another app is good on a phone, where Google names the Android client, and refused on the website', async () => {
  await answer({ azp: 'fixture-android-client' });
  await expect(verify()).rejects.toThrow();
  await expect(onPhone()).resolves.toBe('fixture-subject');
});

test('a token for two apps is good on the website if it was handed to ours, and never on a phone', async () => {
  await answer({ aud: ['fixture-client', 'another-client'], azp: 'fixture-client' });
  await expect(verify()).resolves.toBe('fixture-subject');
  await expect(onPhone()).rejects.toThrow();
});

test('the fake takes a phone’s token only in its own form and for the same nonce', async () => {
  const fake = fakeGoogle('http://localhost:3001');
  expect(fake.clientId).toBe('fixture-web-client');
  await expect(fake.verifyIdToken(fakeIdToken('n'), 'n')).resolves.toBe('fixture-google-account');
  await expect(fake.verifyIdToken(fakeIdToken('n'), 'other')).rejects.toThrow();
  await expect(fake.verifyIdToken('n', 'n')).rejects.toThrow();
});

test('refuses when Google says no', async () => {
  await answer({}, google.privateKey, 400);
  await expect(verify()).rejects.toThrow();
});

test('asks Google only for openid, with the choice of account', () => {
  const url = createGoogleAdapter(env)!.authorize('fixture-state', 'fixture-nonce', 'fixture-verifier');
  expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: 'fixture-client', redirect_uri: 'https://api.example.test/v1/auth/social/google/callback',
    response_type: 'code', scope: 'openid', state: 'fixture-state', nonce: 'fixture-nonce', prompt: 'select_account',
    // The SHA-256 of the verifier.
    code_challenge: '8Dw_rXYDuMBDOofOjlxvMNEALsULmI6c47hS_o9Dkqg', code_challenge_method: 'S256',
  });
});

test.each([
  ['no origin', { OAUTH_API_ORIGIN: undefined }],
  ['no client', { GOOGLE_CLIENT_ID: undefined }],
  ['no secret', { GOOGLE_CLIENT_SECRET: '' }],
  ['plain http outside this computer', { OAUTH_API_ORIGIN: 'http://api.example.test' }],
  ['more than an origin', { OAUTH_API_ORIGIN: 'https://api.example.test/path' }],
  ['no web address', { OAUTH_API_ORIGIN: 'api.example.test' }],
])('is not configured with %s', (_name, change) => {
  expect(createGoogleAdapter({ ...env, ...change })).toBeUndefined();
});

test.each(['http://localhost:3001', 'http://127.0.0.1:3001', 'http://[::1]:3001'])('accepts %s', (origin) => {
  expect(createGoogleAdapter({ ...env, OAUTH_API_ORIGIN: origin })).toBeDefined();
});

test('the fake sends the browser straight back and takes a code once, for the same sign-in', async () => {
  const fake = fakeGoogle('http://localhost:3001');
  const back = () => fake.authorize('s', 'n', 'v');
  const url = back();
  expect(url.origin + url.pathname).toBe('http://localhost:3001/v1/auth/social/google/callback');
  expect(url.searchParams.get('state')).toBe('s');
  const code = url.searchParams.get('code')!;
  await expect(fake.verify(code, 'n', 'v')).resolves.toBe('fixture-google-account');
  await expect(fake.verify(code, 'n', 'v')).rejects.toThrow();
  await expect(fake.verify(back().searchParams.get('code')!, 'other', 'v')).rejects.toThrow();
  await expect(fake.verify(back().searchParams.get('code')!, 'n', 'other')).rejects.toThrow();
});

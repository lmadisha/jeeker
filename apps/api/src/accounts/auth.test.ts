import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { FakePhoneMessageAdapter, fakePhoneAdapters } from '../adapters/phone.fake';
import { PhoneCodes } from './phone-codes';
import { FakeEmailAdapter } from '../adapters/email.fake';
import { createSystemDb } from '../db';
import { EMAIL_CODE_WINDOW_MS, EmailCodes } from '../email/codes';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { memorySignInAttempts } from './sign-in-attempts';
import { InMemoryUserRepository } from './user.repository.fake';
import { createApiServer, type ApiServerOptions } from '../server';

const PIN = '424242';
const phone = '+27821234567';
const phoneSecret = 'fixture-key-for-phone-test-only-123';

let clock = 1_000_000;
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
  clock = 1_000_000;
});

async function start(options?: Partial<ApiServerOptions>) {
  const users = new InMemoryUserRepository([]);
  const server = createApiServer({
    phoneCodes: new PhoneCodes(fakePhoneAdapters(), phoneSecret, PIN),
    users,
    now: () => clock,
    ...options,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown, key?: string, token?: string) => {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key && { 'Idempotency-Key': key }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, body: text ? JSON.parse(text) : null };
  };
  return { base, users, requestPin: (p: unknown, key?: string, channel?: unknown) => post('/v1/auth/pin', { phone: p, channel }, key), verify: (p: unknown, pin: unknown, key?: string) => post('/v1/auth/session', { phone: p, pin }, key), post };
}

test('request a PIN returns 202, then a session token works on /v1/me', async () => {
  const { base, requestPin, verify } = await start();
  expect((await requestPin(phone)).status).toBe(202);
  const session = await verify(phone, PIN);
  expect(session.status).toBe(200);
  expect(Object.keys(session.body)).toEqual(['token']);
  const me = await fetch(`${base}/v1/me`, { headers: { Authorization: `Bearer ${session.body.token}` } });
  expect(me.status).toBe(200);
  expect(((await me.json()) as { types: string[] }).types).toEqual([]); // new user: no type yet
});

test('tokens differ per sign-in and are random', async () => {
  const { requestPin, verify } = await start();
  await requestPin(phone);
  const a = await verify(phone, PIN);
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  await requestPin(phone);
  const b = await verify(phone, PIN);
  expect(a.body.token).not.toBe(b.body.token);
});

test('erases private media, invalidates every old session and allows a fresh account after PIN', async () => {
  const storage = new FakeStorageAdapter();
  const { base, users, requestPin, verify } = await start({ storage });
  await requestPin(phone);
  const first = (await verify(phone, PIN, 'first-pin')).body.token;
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  await requestPin(phone);
  const second = (await verify(phone, PIN, 'second-pin')).body.token;
  const me = (token: string) => fetch(`${base}/v1/me`, { headers: { Authorization: `Bearer ${token}` } });
  const { id } = await (await me(first)).json() as { id: string };
  const photo = `profile-photos/${id}/superseded.jpg`;
  const document = `id-documents/${id}/document`;
  for (const path of [photo, document]) await storage.put(path, new Uint8Array([1]), 'image/jpeg');
  await users.updateDetails(id, { firstName: 'Old', surname: 'Account', dateOfBirth: '1990-04-25' });
  const erase = (confirm: boolean) => fetch(`${base}/v1/me/delete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${first}`, 'Idempotency-Key': 'erase', 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm }),
  });

  expect((await erase(false)).status).toBe(422);
  expect((await me(first)).status).toBe(200);
  expect(await (await erase(true)).json()).toEqual({ deleted: true });
  expect(await (await erase(true)).json()).toEqual({ deleted: true });
  for (const path of [photo, document]) expect(await storage.exists(path)).toBe(false);
  expect(await users.findById(id)).toBeNull();
  expect(await users.updatePhotoPath(id, photo)).toBe(false);
  expect(await users.updateDetails(id, { firstName: 'Late', surname: 'Change', dateOfBirth: '1990-04-25' })).toBeNull();

  expect((await me(first)).status).toBe(401);
  expect((await me(second)).status).toBe(401);
  expect((await verify(phone, PIN, 'first-pin')).status).toBe(401);
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  await requestPin(phone);
  const renewed = (await verify(phone, PIN, 'fresh-pin')).body.token;
  expect(await (await me(renewed)).json()).toMatchObject({ id: expect.not.stringMatching(id), first_name: null });
  expect((await me(first)).status).toBe(401);
  expect((await me(second)).status).toBe(401);
});

test('does not report success when storage cleanup fails and resumes with the same key', async () => {
  const storage = new FakeStorageAdapter();
  const { base, requestPin, verify } = await start({ storage });
  await requestPin(phone);
  const token = (await verify(phone, PIN)).body.token;
  const headers = { Authorization: `Bearer ${token}`, 'Idempotency-Key': 'erase', 'Content-Type': 'application/json' };
  const { id } = await (await fetch(`${base}/v1/me`, { headers })).json() as { id: string };
  const path = `id-documents/${id}/document`;
  const anotherPath = `id-documents/${id}/another-document`;
  await storage.put(path, new Uint8Array([1]), 'image/jpeg');
  await storage.put(anotherPath, new Uint8Array([1]), 'image/jpeg');
  const drop = vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('unavailable'));
  const erase = () => fetch(`${base}/v1/me/delete`, { method: 'POST', headers, body: '{"confirm":true}' });
  try {
    const pending = await erase();
    expect(pending.status).toBe(503);
    expect(await pending.json()).toMatchObject({ error: { code: 'account_deletion_cleanup_pending' } });
    expect((await fetch(`${base}/v1/me`, { headers })).status).toBe(401);
    expect(await storage.exists(path)).toBe(true);
    expect(await storage.exists(anotherPath)).toBe(false);
    expect(await (await erase()).json()).toEqual({ deleted: true });
    expect(await storage.exists(path)).toBe(false);
  } finally {
    drop.mockRestore();
  }
});

test('unavailable erasure verification leaves the account and bearer active', async () => {
  const storage = Object.assign(new FakeStorageAdapter(), {
    checkErasureAvailable: vi.fn().mockRejectedValue(new Error('cannot list retained versions')),
  });
  const { base, requestPin, verify } = await start({ storage });
  await requestPin(phone);
  const token = (await verify(phone, PIN)).body.token;
  const headers = { Authorization: `Bearer ${token}`, 'Idempotency-Key': 'erase', 'Content-Type': 'application/json' };
  const result = await fetch(`${base}/v1/me/delete`, { method: 'POST', headers, body: '{"confirm":true}' });
  expect(result.status).toBe(503);
  expect(await result.json()).toMatchObject({ error: { code: 'account_deletion_unavailable' } });
  expect((await fetch(`${base}/v1/me`, { headers })).status).toBe(200);
});

test.each(['0821234567', '+0123456789', '+27 82 123 4567', '', 42, null])('422 validation_failed for phone %j', async (bad) => {
  const { requestPin, verify } = await start();
  for (const res of [await requestPin(bad), await verify(bad, PIN)]) {
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
  }
});

test.each(['12345', 'abcdef', '1234567', 123456, undefined])('422 validation_failed for malformed pin %j', async (bad) => {
  const { verify } = await start();
  const res = await verify(phone, bad);
  expect(res.status).toBe(422);
  expect(res.body.error.code).toBe('validation_failed');
});

test('422 for a body that is not JSON', async () => {
  const { post } = await start();
  expect((await post('/v1/auth/pin', '{nope')).body.error.code).toBe('validation_failed');
});

test('401 invalid_pin for a wrong PIN, and the PIN is not echoed', async () => {
  const { verify } = await start();
  const wrong = '111111';
  const res = await verify(phone, wrong);
  expect(res.status).toBe(401);
  expect(res.body.error.code).toBe('invalid_pin');
  for (const secret of [wrong, PIN, phone]) expect(res.text).not.toContain(secret);
});

test('error paths and the server never echo or log phone, PIN or token', async () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
  const { requestPin, verify } = await start();
  const responses = [
    await requestPin('bad'),
    await requestPin(phone),
    await requestPin(phone),
    await verify(phone, '999999'),
    await verify('bad', '999999'),
  ];
  const ok = await verify(phone, PIN);
  for (const r of responses) for (const secret of ['999999', PIN, phone, ok.body.token]) expect(r.text).not.toContain(secret);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test('429 rate_limited with retry_after_seconds, then allowed after the wait', async () => {
  const { requestPin } = await start();
  expect((await requestPin(phone)).status).toBe(202);
  clock += 10_000;
  const early = await requestPin(phone);
  expect(early.status).toBe(429);
  expect(early.body.error.code).toBe('rate_limited');
  expect(early.body.error.details.retry_after_seconds).toBe(PIN_RESEND_WAIT_SECONDS - 10);
  expect(early.headers.get('retry-after')).toBe(String(PIN_RESEND_WAIT_SECONDS - 10));
  // another number is not blocked
  expect((await requestPin('+27821230000')).status).toBe(202);
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  expect((await requestPin(phone)).status).toBe(202);
});

test('idempotent replay returns the first response without repeating the work', async () => {
  const { requestPin, verify } = await start();
  const key = 'a1b2c3';
  expect((await requestPin(phone, key)).status).toBe(202);
  const replay = await requestPin(phone, key); // would be 429 without the key
  expect(replay.status).toBe(202);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');

  const first = await verify(phone, PIN, 'k2');
  const again = await verify(phone, PIN, 'k2');
  expect(again.status).toBe(200);
  expect(again.body.token).toBe(first.body.token);
});

test('409 idempotency_conflict when a key is reused for a different request', async () => {
  const { requestPin } = await start();
  await requestPin(phone, 'same');
  const res = await requestPin('+27821230000', 'same');
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('idempotency_conflict');
});

test('503 sign_in_unavailable without an adapter, and 405 for other methods', async () => {
  const { base, requestPin, verify } = await start({ phoneCodes: undefined });
  for (const res of [await requestPin(phone), await verify(phone, PIN)]) {
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('sign_in_unavailable');
  }
  const ready = await start();
  expect((await fetch(`${ready.base}/v1/auth/pin`)).status).toBe(405);
  void base;
});

test('first verify creates the user once; a second sign-in reuses it', async () => {
  const { users, requestPin, verify } = await start();
  expect((await verify(phone, PIN)).status).toBe(401);
  expect(users.count()).toBe(0);
  await requestPin(phone);
  expect((await verify(phone, PIN)).status).toBe(200);
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  await requestPin(phone);
  expect((await verify(phone, PIN)).status).toBe(200);
  expect(users.count()).toBe(1);
  await requestPin('+27821230000');
  await verify('+27821230000', PIN);
  expect(users.count()).toBe(2);
});

test('CORS: allows the configured web origin only', async () => {
  const { base } = await start({ allowedOrigin: 'http://localhost:3000' });
  const pre = await fetch(`${base}/v1/auth/pin`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:3000' } });
  expect(pre.status).toBe(204);
  expect(pre.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
  expect(pre.headers.get('access-control-allow-headers')).toContain('Idempotency-Key');
});

test('phone resend wait and wrong-code cap are shared across channels', async () => {
  const { requestPin, verify } = await start();
  await requestPin(phone);
  for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) expect((await verify(phone, '111111')).status).toBe(401);
  const locked = await verify(phone, PIN);
  expect(locked.status).toBe(429);
  expect(locked.body.error).toMatchObject({
    code: 'rate_limited',
    details: { reason: 'new_pin_required', retry_after_seconds: PIN_RESEND_WAIT_SECONDS },
  });
  expect(locked.headers.get('Retry-After')).toBe(String(PIN_RESEND_WAIT_SECONDS));
  // a new PIN still waits out the resend wait
  expect((await requestPin(phone, undefined, 'whatsapp')).status).toBe(429);
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  const readyToResend = await verify(phone, PIN);
  expect(readyToResend.status).toBe(429);
  expect(readyToResend.body.error).toMatchObject({
    code: 'rate_limited',
    details: { reason: 'new_pin_required', retry_after_seconds: 1 },
  });
  expect(readyToResend.headers.get('Retry-After')).toBe('1');
  expect((await requestPin(phone, undefined, 'whatsapp')).status).toBe(202);
  expect((await verify(phone, PIN)).status).toBe(429);
  clock += EMAIL_CODE_WINDOW_MS;
  expect((await requestPin(phone)).status).toBe(202);
  expect((await verify(phone, PIN)).status).toBe(200);
});

test('wrong PINs for one number do not lock another', async () => {
  const { requestPin, verify } = await start();
  await requestPin(phone);
  await requestPin('+27821230000');
  for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) await verify(phone, '111111');
  expect((await verify('+27821230000', PIN)).status).toBe(200);
});

const email = 'owner@example.net';
const phonePath = '/v1/me/phone';
const verifyPhonePath = '/v1/me/phone/verify';

async function startWithEmail(options?: Partial<ApiServerOptions>) {
  const emailAdapter = new FakeEmailAdapter(() => {});
  const emailCodes = new EmailCodes(emailAdapter, 'fixture-key-for-email-test-only-123');
  const env = await start({ emailCodes, ...options });
  const send = (address: string, key: string) => env.post('/v1/auth/pin', { email: address }, key);
  const verifyEmail = (address: string, pin: string, key: string) =>
    env.post('/v1/auth/session', { email: address, pin }, key);
  const deliveredCode = () => emailAdapter.sent.at(-1)!.text.match(/\b\d{6}\b/)![0];
  const me = async (token: string) => {
    const response = await fetch(`${env.base}/v1/me`, { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(200);
    return response.json() as Promise<{ id: string }>;
  };
  return { ...env, send, verifyEmail, deliveredCode, me };
}

test('email sign-up creates a verified account and both verified identities reach it', async () => {
  const { send, verifyEmail, deliveredCode, me, post, requestPin, verify, users } = await startWithEmail();
  const requested = await send(`  ${email.toUpperCase()}  `, 'send-email');
  expect(requested.status).toBe(202);
  expect(users.count()).toBe(0);

  const firstCode = deliveredCode();
  const signedIn = await verifyEmail(email, firstCode, 'session');
  expect(signedIn.status).toBe(200);
  const token = signedIn.body.token;
  const account = await me(token);
  expect(account).toMatchObject({ email, email_verified: true, phone: null, pendingEmail: null });

  expect((await post(phonePath, { phone }, 'send-phone', token)).status).toBe(202);
  const attached = await post(verifyPhonePath, { phone, pin: PIN }, 'verify-phone', token);
  expect(attached.status).toBe(200);
  expect(await me(token)).toMatchObject({ id: account.id, phone });
  expect((await post(verifyPhonePath, { phone, pin: PIN }, 'verify-phone', token)).body).toEqual(attached.body);
  expect((await post(verifyPhonePath, { phone, pin: PIN }, 'verify-phone-elsewhere', token)).status).toBe(429);

  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  expect((await requestPin(phone)).status).toBe(202);
  const signedInByPhone = await verify(phone, PIN, 'phone-session');
  expect(signedInByPhone.status).toBe(200);
  expect(await me(signedInByPhone.body.token)).toMatchObject({ id: account.id });
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  const requestedAgain = await send(email, 'resend-email');
  expect({ status: requestedAgain.status, body: requestedAgain.body }).toEqual({ status: requested.status, body: requested.body });
  expect(deliveredCode()).not.toBe(firstCode);
  expect((await verifyEmail(email, firstCode, 'old-code')).status).toBe(401);
  const signedInByEmail = await verifyEmail(email, deliveredCode(), 'email-session');
  expect(signedInByEmail.status).toBe(200);
  expect(await me(signedInByEmail.body.token)).toMatchObject({ id: account.id });
  expect(users.count()).toBe(1);
});

test('an email sign-in code only authorizes one session across distinct requests', async () => {
  const { send, verifyEmail, deliveredCode } = await startWithEmail();
  expect((await send(email, 'send-email')).status).toBe(202);
  const code = deliveredCode();
  const results = await Promise.all([
    verifyEmail(email, code, 'session-one'),
    verifyEmail(email, code, 'session-two'),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 429]);
  expect((await send(email, 'early-resend')).status).toBe(429);
});

test('a lost email sign-in reply can be retried with its key on another instance', async () => {
  const users = new InMemoryUserRepository([]);
  const shared = { users, signInAttempts: memorySignInAttempts(), signInAttemptSecret: randomUUID() };
  const first = await startWithEmail(shared);
  const second = await startWithEmail(shared);
  expect((await first.send(email, 'send-email')).status).toBe(202);
  const code = first.deliveredCode();
  const lost = await first.verifyEmail(email, code, 'session');
  expect(lost.status).toBe(200);
  const retried = await second.verifyEmail(email, code, 'session');
  expect(retried.status).toBe(200);
  expect(await second.me(retried.body.token)).toMatchObject({ id: (await first.me(lost.body.token)).id });
  expect((await second.verifyEmail(email, code, 'another-session')).status).toBe(429);
  const third = await startWithEmail(shared);
  expect((await third.verifyEmail(email, code === '000000' ? '000001' : '000000', 'session')).status).toBe(429);
  expect(users.count()).toBe(1);
});

test('an account with a phone cannot send a linking PIN', async () => {
  const adapter = new FakePhoneMessageAdapter();
  const send = vi.spyOn(adapter, 'send');
  const { post, requestPin, verify } = await start({ phoneCodes: new PhoneCodes({ sms: adapter }, phoneSecret, PIN) });
  await requestPin(phone);
  const { body: { token } } = await verify(phone, PIN, 'session');
  send.mockClear();
  const result = await post(phonePath, { phone: '+27821230000' }, 'link', token);
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('phone_exists');
  expect(send).not.toHaveBeenCalled();
});

test('phone linking throttles one account across different destination numbers', async () => {
  const adapter = new FakePhoneMessageAdapter();
  const sms = vi.spyOn(adapter, 'send');
  const phoneCodes = new PhoneCodes({ sms: adapter, whatsapp: adapter }, phoneSecret, PIN);
  const { post, send, verifyEmail, deliveredCode } = await startWithEmail({ phoneCodes });
  expect((await send(email, 'send-email')).status).toBe(202);
  const { body: { token } } = await verifyEmail(email, deliveredCode(), 'session');
  const otherPhone = '+27821230000';
  expect((await post(phonePath, { phone }, 'first', token)).status).toBe(202);
  const limited = await post(phonePath, { phone: otherPhone, channel: 'whatsapp' }, 'second', token);
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get('retry-after'))).toBe(PIN_RESEND_WAIT_SECONDS);
  expect(sms).toHaveBeenCalledTimes(1);

  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  expect((await post(phonePath, { phone: otherPhone, channel: 'whatsapp' }, 'second', token)).status).toBe(202);
  expect(sms).toHaveBeenCalledTimes(2);
});

test('phone linking exposes a conflict only after a correct PIN', async () => {
  const { post, send, verifyEmail, deliveredCode, requestPin, verify, me } = await startWithEmail();
  await requestPin(phone);
  expect((await verify(phone, PIN, 'existing-phone')).status).toBe(200);
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  expect((await send(email, 'send-email')).status).toBe(202);
  const { body: { token } } = await verifyEmail(email, deliveredCode(), 'session');

  for (const [path, body] of [[phonePath, { phone }], [verifyPhonePath, { phone, pin: PIN }]] as const) {
    expect((await post(path, body, 'write')).status).toBe(401);
    expect((await post(path, body, undefined, token)).body.error).toMatchObject({
      code: 'validation_failed', details: { field: 'idempotency_key' },
    });
  }
  const requested = await post(phonePath, { phone }, 'send-phone', token);
  expect(requested.status).toBe(202);
  const wrong = await post(verifyPhonePath, { phone, pin: '999999' }, 'wrong', token);
  expect(wrong.status).toBe(401);
  expect(wrong.body.error.code).toBe('invalid_pin');
  const taken = await post(verifyPhonePath, { phone, pin: PIN }, 'valid', token);
  expect(taken.status).toBe(409);
  expect(taken.body.error.code).toBe('phone_taken');
  expect(taken.text).not.toContain(phone);
  expect(taken.text).not.toContain(PIN);
  expect(await me(token)).toMatchObject({ phone: null });
});

test.each(['/v1/auth/pin', '/v1/auth/session'])('%s requires exactly one sign-in identity', async (path) => {
  const { post } = await startWithEmail();
  for (const identity of [{}, { phone, email }, { phone, email: null }]) {
    const result = await post(path, { ...identity, ...(path.endsWith('session') && { pin: PIN }) }, 'bad-identity');
    expect(result.status).toBe(422);
    expect(result.body.error.code).toBe('validation_failed');
  }
});

test('a delivered email code retains its attempt count over the window boundary', async () => {
  clock = 2 * EMAIL_CODE_WINDOW_MS - 5_000;
  const { send, verifyEmail, deliveredCode } = await startWithEmail();
  expect((await send(email, 'send-email')).status).toBe(202);
  const code = deliveredCode();
  const wrong = code === '000000' ? '000001' : '000000';
  for (let index = 0; index < MAX_PIN_ATTEMPTS - 1; index += 1) {
    expect((await verifyEmail(email, wrong, `wrong-${index}`)).status).toBe(401);
  }
  clock += 10_000;
  expect((await verifyEmail(email, wrong, 'last-wrong')).status).toBe(401);
  expect((await verifyEmail(email, code, 'locked')).status).toBe(429);
});

test('an email code delivered just before a window boundary remains valid after it', async () => {
  clock = 2 * EMAIL_CODE_WINDOW_MS - 5_000;
  const { send, verifyEmail, deliveredCode } = await startWithEmail();
  expect((await send(email, 'send-email')).status).toBe(202);
  clock += 10_000;
  expect((await verifyEmail(email, deliveredCode(), 'verify')).status).toBe(200);
});

test('an email sign-in resend keeps the wrong-attempt cap for the issue window', async () => {
  const { send, verifyEmail, deliveredCode } = await startWithEmail();
  expect((await send(email, 'send')).status).toBe(202);
  const wrong = deliveredCode() === '000000' ? '000001' : '000000';
  for (let index = 0; index < MAX_PIN_ATTEMPTS; index += 1) {
    expect((await verifyEmail(email, wrong, `wrong-${index}`)).status).toBe(401);
  }
  clock += PIN_RESEND_WAIT_SECONDS * 1000;
  expect((await send(email, 'resend')).status).toBe(202);
  expect((await verifyEmail(email, deliveredCode(), 'locked')).status).toBe(429);
});

test('an email sign-in code expires exactly ten minutes after sending', async () => {
  const { send, verifyEmail, deliveredCode } = await startWithEmail();
  expect((await send(email, 'send')).status).toBe(202);
  clock += EMAIL_CODE_WINDOW_MS;
  expect((await verifyEmail(email, deliveredCode(), 'expired')).status).toBe(401);
});

const systemDatabaseUrl = process.env.TEST_SYSTEM_DATABASE_URL;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

test('invalid channel is rejected and an unconfigured channel leaves the wait free', async () => {
  const phoneCodes = new PhoneCodes({ sms: new FakePhoneMessageAdapter() }, phoneSecret, PIN);
  const { requestPin } = await start({ phoneCodes });
  const invalid = await requestPin(phone, undefined, null);
  expect(invalid.status).toBe(400);
  expect(invalid.body.error).toMatchObject({ code: 'validation_failed', details: { field: 'channel' } });
  const unavailable = await requestPin(phone, 'send-whatsapp', 'whatsapp');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body.error.code).toBe('sign_in_unavailable');
  expect((await requestPin(phone)).status).toBe(202);
});

test('linking validates the channel and an unconfigured channel leaves both send limits free', async () => {
  const phoneCodes = new PhoneCodes({ sms: new FakePhoneMessageAdapter() }, phoneSecret, PIN);
  const { post, verifyEmail, deliveredCode } = await startWithEmail({ phoneCodes });
  expect((await post('/v1/auth/pin', { email, channel: false }, 'email-send')).status).toBe(202);
  const { body: { token } } = await verifyEmail(email, deliveredCode(), 'email-session');
  const invalid = await post(phonePath, { phone, channel: false }, 'link-invalid', token);
  expect(invalid.status).toBe(400);
  expect(invalid.body.error).toMatchObject({ code: 'validation_failed', details: { field: 'channel' } });
  expect((await post(phonePath, { phone, channel: 'whatsapp' }, 'link-whatsapp', token)).status).toBe(503);
  expect((await post(phonePath, { phone }, 'link-sms', token)).status).toBe(202);
});

test('an unused phone code expires ten minutes after its request', async () => {
  const { requestPin, verify } = await start();
  expect((await requestPin(phone)).status).toBe(202);
  clock += EMAIL_CODE_WINDOW_MS;
  expect((await verify(phone, PIN)).status).toBe(401);
});

test('failed phone delivery returns a safe error and retains the resend wait', async () => {
  const failed = vi.fn().mockRejectedValue(new Error(phone));
  const phoneCodes = new PhoneCodes({ sms: { send: failed }, whatsapp: new FakePhoneMessageAdapter() }, phoneSecret, PIN);
  const { requestPin } = await start({ phoneCodes });
  const unavailable = await requestPin(phone);
  expect(unavailable.status).toBe(503);
  expect(unavailable.body.error.code).toBe('sign_in_unavailable');
  expect(unavailable.text).not.toContain(phone);
  expect((await requestPin(phone, undefined, 'whatsapp')).status).toBe(429);
});

test('the delivered phone code works once and accepts a same-key retry on another instance', async () => {
  const send = vi.fn<(_phone: string, _text: string) => Promise<void>>().mockResolvedValue(undefined);
  const phoneCodes = new PhoneCodes({ whatsapp: { send } }, phoneSecret);
  const shared = { phoneCodes, users: new InMemoryUserRepository([]), signInAttempts: memorySignInAttempts(), signInAttemptSecret: randomUUID() };
  const first = await start(shared);
  const second = await start(shared);
  expect((await first.requestPin(phone, 'send', 'whatsapp')).status).toBe(202);
  const code = send.mock.calls[0]![1].match(/\b\d{6}\b/)![0];
  expect((await first.verify(phone, code, 'session')).status).toBe(200);
  expect((await second.verify(phone, code, 'session')).status).toBe(200);
  expect((await second.verify(phone, code, 'different-key')).status).toBe(429);
});

test.skipIf(!systemDatabaseUrl)('Postgres commits provider reservations across instances before calling the provider', async () => {
  const applicationName = `sign_in_test_${randomUUID()}`;
  const url = new URL(systemDatabaseUrl!);
  url.searchParams.set('application_name', applicationName);
  const databaseA = createSystemDb(url.toString());
  const databaseB = createSystemDb(systemDatabaseUrl!);
  const sending = deferred<void>();
  const sent = deferred<void>();
  const adapter = new FakePhoneMessageAdapter();
  const requestPin = vi.spyOn(adapter, 'send').mockImplementationOnce(() => {
    sending.resolve();
    return sent.promise;
  });
  const phoneCodes = new PhoneCodes({ sms: adapter }, phoneSecret, PIN);
  const shared = { phoneCodes, signInAttemptSecret: randomUUID(), now: Date.now };
  const readTransactions = () => databaseB.transaction((tx) => tx.query(
    'select pid from pg_stat_activity where application_name = $1 and xact_start is not null',
    [applicationName],
  ));
  let send: ReturnType<Awaited<ReturnType<typeof start>>['requestPin']> | undefined;
  try {
    const first = await start({ ...shared, systemDb: databaseA });
    const second = await start({ ...shared, systemDb: databaseB });
    send = first.requestPin(phone, 'send');
    await sending.promise;
    expect((await readTransactions()).rowCount).toBe(0);
    const early = await second.requestPin(phone, 'early');
    expect(early.status).toBe(429);
    expect(Number(early.headers.get('Retry-After'))).toBeGreaterThan(0);

    sent.reject(new Error('Fixture transport failure'));
    expect((await send).status).toBe(503);
    expect((await second.requestPin(phone, 'retry')).status).toBe(429);
    expect(requestPin).toHaveBeenCalledTimes(1);

    const attempts = await Promise.all(Array.from({ length: MAX_PIN_ATTEMPTS + 1 }, (_, index) =>
      (index % 2 === 0 ? first : second).verify(phone, '000000', `wrong-${index}`)));
    expect(attempts.filter(({ status }) => status === 401)).toHaveLength(MAX_PIN_ATTEMPTS);
    expect(attempts.filter(({ status }) => status === 429)).toHaveLength(1);
  } finally {
    sent.resolve();
    await send;
    await Promise.all([databaseA.end(), databaseB.end()]);
  }
});

test.skipIf(!systemDatabaseUrl)('Postgres shares code consumption and resend limits across API instances', async () => {
  const databaseA = createSystemDb(systemDatabaseUrl!);
  const databaseB = createSystemDb(systemDatabaseUrl!);
  const signInAttemptSecret = randomUUID();
  const secret = randomUUID();
  const adapter = new FakeEmailAdapter(() => {});
  let instant = Math.floor(Date.now() / EMAIL_CODE_WINDOW_MS) * EMAIL_CODE_WINDOW_MS + 60_000;
  const now = () => instant;
  try {
    const users = new InMemoryUserRepository([]);
    const shared = { users, signInAttemptSecret, now, emailCodes: new EmailCodes(adapter, secret) };
    const first = await start({ ...shared, systemDb: databaseA });
    const second = await start({ ...shared, systemDb: databaseB });
    const address = `${randomUUID()}@example.net`;
    expect((await first.post('/v1/auth/pin', { email: address }, 'send')).status).toBe(202);
    expect((await second.post('/v1/auth/pin', { email: address }, 'early')).status).toBe(429);

    const valid = adapter.sent[0]!.text.match(/\b\d{6}\b/)![0];
    const wrong = valid === '000000' ? '000001' : '000000';
    for (let index = 0; index < MAX_PIN_ATTEMPTS; index += 1) {
      const instance = index % 2 === 0 ? first : second;
      const attempt = await instance.post('/v1/auth/session', { email: address, pin: wrong }, `try-${index}`);
      expect(attempt.status).toBe(401);
    }
    for (const instance of [first, second]) {
      const locked = await instance.post('/v1/auth/session', { email: address, pin: valid }, 'locked');
      expect(locked.status).toBe(429);
      expect(locked.body.error).toMatchObject({ code: 'rate_limited', details: { reason: 'new_pin_required' } });
    }

    const usable = `${randomUUID()}@example.net`;
    expect((await first.post('/v1/auth/pin', { email: usable }, 'send-usable')).status).toBe(202);
    const pin = adapter.sent.at(-1)!.text.match(/\b\d{6}\b/)![0];
    const sessions = await Promise.all([
      first.post('/v1/auth/session', { email: usable, pin }, 'first-session'),
      second.post('/v1/auth/session', { email: usable, pin }, 'second-session'),
    ]);
    expect(sessions.map(({ status }) => status).sort()).toEqual([200, 429]);
    const winner = sessions[0]?.status === 200 ? 0 : 1;
    const replay = await [second, first][winner]!.post('/v1/auth/session', { email: usable, pin },
      ['first-session', 'second-session'][winner]);
    expect(replay.status).toBe(200);
    expect((await second.post('/v1/auth/pin', { email: usable }, 'early-resend')).status).toBe(429);

    instant += PIN_RESEND_WAIT_SECONDS * 1000;
    expect((await first.post('/v1/auth/session', { email: usable, pin }, 'replay-after-wait')).status).toBe(429);
    expect((await second.post('/v1/auth/pin', { email: usable }, 'resend-usable')).status).toBe(202);
    const freshPin = adapter.sent.at(-1)!.text.match(/\b\d{6}\b/)![0];
    expect((await first.post('/v1/auth/session', { email: usable, pin: freshPin }, 'fresh-session')).status).toBe(200);

    const token = sessions.find(({ status }) => status === 200)!.body.token;
    const sends = await Promise.all([
      first.post(phonePath, { phone }, 'first-link', token),
      second.post(phonePath, { phone: '+27821230000' }, 'second-link', token),
    ]);
    expect(sends.map(({ status }) => status).sort()).toEqual([202, 429]);
  } finally {
    await databaseA.end();
    await databaseB.end();
  }
});

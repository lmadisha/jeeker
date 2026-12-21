import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeEmailAdapter } from '../adapters/email.fake';
import { EmailCodes } from '../email/codes';
import { createApiServer, type ApiServerOptions } from '../server';
import { InMemoryUserRepository } from './user.repository.fake';
import type { UserAccount } from './user.repository';
import { memorySignInAttempts } from './sign-in-attempts';

const address = 'owner@example.net';
const takenAddress = 'other@example.net';
const validPin = '654321';
const wrongPin = '000001';
const emailPath = '/v1/me/email';
const verifyPath = '/v1/me/email/verify';

interface Body {
  error: { code: string; details?: Record<string, unknown> };
}

const user = (id: string, fields: Partial<UserAccount> = {}): UserAccount => ({
  id,
  types: ['worker'],
  idVerified: false,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  email: null,
  emailVerified: false,
  ...fields,
});

const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function serve(options: ApiServerOptions) {
  const server = createApiServer(options).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  return async (path: string, token: string, body?: unknown, key?: string) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(key && { 'Idempotency-Key': key }),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: await response.json() as Body };
  };
}

async function setup(fixedCode: string | null = validPin) {
  const users = new InMemoryUserRepository([
    user('owner'),
    user('other', { email: takenAddress, emailVerified: true }),
    user('admin', { types: [], adminLevel: 'moderator' }),
    user('suspended', { suspended: true }),
  ]);
  const auth = new FakeAuthAdapter({ owner: 'owner', other: 'other', admin: 'admin', suspended: 'suspended' }, { pin: validPin });
  const adapter = new FakeEmailAdapter(() => {});
  const send = vi.spyOn(adapter, 'send');
  let time = Date.parse('2026-12-17T10:00:00Z');
  const emailCodes = new EmailCodes(adapter, 'fixture-key-for-email-test-only-123', { fixedCode: fixedCode ?? undefined });
  const verify = vi.spyOn(emailCodes, 'check');
  const call = await serve({ users, auth, emailCodes, now: () => time });
  return {
    call,
    users,
    send,
    adapter,
    verify,
    resendReady: () => { time += PIN_RESEND_WAIT_SECONDS * 1000; },
    nextWindow: () => { time += 10 * 60 * 1000; },
    save: (email: unknown, key = 'save') => call(emailPath, 'owner', { email }, key),
    confirm: (pin: string, key = 'confirm') => call(verifyPath, 'owner', { pin }, key),
  };
}

test('validates address shape and requires an idempotency key for both writes', async () => {
  const { call, save, send } = await setup();
  const invalid = await save('owner @example.net');
  expect(invalid.status).toBe(422);
  expect(invalid.body.error).toMatchObject({ code: 'validation_failed', details: { field: 'email' } });
  expect(JSON.stringify(invalid.body)).not.toContain('example.net');
  // A display name would let nodemailer deliver to a mailbox other than the one stored.
  expect((await save('first<owner@example.net>')).status).toBe(422);

  for (const [path, body] of [[emailPath, { email: address }], [verifyPath, { pin: validPin }]] as const) {
    const missing = await call(path, 'owner', body);
    expect(missing.status).toBe(422);
    expect(missing.body.error).toMatchObject({ code: 'validation_failed', details: { field: 'idempotency_key' } });
  }
  expect(send).not.toHaveBeenCalled();
});

test('checks the session and account permission before inspecting the request', async () => {
  const { call, send } = await setup();
  for (const path of [emailPath, verifyPath]) {
    const signedOut = await call(path, 'unknown', {}, 'write');
    expect(signedOut.status).toBe(401);
    expect(signedOut.body.error.code).toBe('unauthenticated');
    const denied = await call(path, 'admin', {}, 'write');
    expect(denied.status).toBe(403);
    expect(denied.body.error).toMatchObject({ code: 'permission_denied', details: { permission: 'account.manage' } });
    const suspended = await call(path, 'suspended', {}, 'write');
    expect(suspended.status).toBe(403);
    expect(suspended.body.error.code).toBe('account_suspended');
  }
  expect(send).not.toHaveBeenCalled();
});

test('saving an already verified address sends a code and confirmation returns email_taken', async () => {
  const { call, confirm, save, send } = await setup();
  expect((await save(takenAddress)).status).toBe(200);
  expect(send).toHaveBeenCalledOnce();
  const taken = await confirm(validPin);
  expect(taken.status).toBe(409);
  expect(taken.body.error.code).toBe('email_taken');
  expect(JSON.stringify(taken.body)).not.toContain(takenAddress);
  expect(JSON.stringify(taken.body)).not.toContain(validPin);
  expect((await call('/v1/me', 'owner')).body).toMatchObject({ email_verified: false });
});

test('a code accepted after the saved address changes returns invalid_pin', async () => {
  const { call, confirm, save, users, verify } = await setup();
  expect((await save(address)).status).toBe(200);
  verify.mockImplementationOnce(async () => {
    // Model a second API instance saving an address while the provider checks the code.
    expect(await users.saveEmail('owner', 'changed@example.net', async () => {})).toBe(true);
    return true;
  });
  const stale = await confirm(validPin);
  expect(stale.status).toBe(401);
  expect(stale.body.error.code).toBe('invalid_pin');
  expect((await call('/v1/me', 'owner')).body).toMatchObject({ email_verified: false });
});

test('normalises the address, returns only the signed-in account data, and replays writes', async () => {
  const { adapter, call, confirm, save, send, verify } = await setup();
  const saved = await save(`  ${address.toUpperCase()}  `);
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject({ id: 'owner', email: address, email_verified: false });
  const savedAgain = await save(address);
  expect(savedAgain.body).toEqual(saved.body);
  expect(savedAgain.headers.get('idempotency-replayed')).toBe('true');
  expect(send).toHaveBeenCalledTimes(1);
  const conflict = await save('different@example.net');
  expect(conflict.status).toBe(409);
  expect(conflict.body.error.code).toBe('idempotency_conflict');
  expect(send).toHaveBeenCalledTimes(1);

  const wrong = await confirm(wrongPin, 'wrong');
  expect(wrong.status).toBe(401);
  expect(wrong.body.error.code).toBe('invalid_pin');
  expect(JSON.stringify(wrong.body)).not.toContain(wrongPin);

  expect(send.mock.calls[0]?.[1]).toBe('email_code');
  const deliveredPin = adapter.sent[0]!.text.match(/\b\d{6}\b/)![0];
  const confirmed = await confirm(deliveredPin);
  expect(confirmed.status).toBe(200);
  expect(confirmed.body).toMatchObject({ id: 'owner', email: address, email_verified: true });
  const replay = await confirm(validPin);
  expect(replay.body).toEqual(confirmed.body);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect(verify).toHaveBeenCalledTimes(2);

  const own = await call('/v1/me', 'owner');
  expect(own.body).toMatchObject({ email: address, email_verified: true });
  const other = await call('/v1/me', 'other');
  expect(other.body).toMatchObject({ email: takenAddress, email_verified: true });
  expect(other.body).not.toHaveProperty('email_verified_at');

  const updated = await save('changed@example.net', 'change');
  expect(updated.status).toBe(200);
  expect(updated.body).toMatchObject({ email: address, email_verified: true, pendingEmail: 'changed@example.net' });
  expect((await call('/v1/me', 'owner')).body).toMatchObject({
    email: address, email_verified: true, pendingEmail: 'changed@example.net',
  });
  const swapped = await confirm(validPin, 'confirm-change');
  expect(swapped.status).toBe(200);
  expect(swapped.body).toMatchObject({ email: 'changed@example.net', email_verified: true, pendingEmail: null });
});

test('a verified email code cannot be used again with a new idempotency key', async () => {
  const { save, confirm } = await setup();
  expect((await save(address)).status).toBe(200);
  expect((await confirm(validPin)).status).toBe(200);
  expect((await confirm(validPin, 'distinct-confirmation')).status).toBe(429);
});

test('saving the verified email again replaces the code in the same window', async () => {
  const { adapter, save, confirm, resendReady } = await setup(null);
  const deliveredCode = () => adapter.sent.at(-1)!.text.match(/\b\d{6}\b/)![0];
  expect((await save(address)).status).toBe(200);
  const firstCode = deliveredCode();
  expect((await confirm(firstCode)).status).toBe(200);

  resendReady();
  expect((await save(address, 'save-again')).status).toBe(200);
  expect(deliveredCode()).not.toBe(firstCode);
  expect((await confirm(firstCode, 'old-code')).status).toBe(401);
  expect((await confirm(deliveredCode(), 'new-code')).status).toBe(200);
});

test('enforces the resend wait and limits attempts until a new code is sent', async () => {
  const { confirm, save, resendReady, nextWindow, send, verify } = await setup();
  expect((await save(address)).status).toBe(200);
  const resend = await save(address, 'early');
  expect(resend.status).toBe(429);
  expect(resend.body.error.code).toBe('rate_limited');
  expect(Number(resend.headers.get('retry-after'))).toBe(PIN_RESEND_WAIT_SECONDS);

  for (let attempt = 0; attempt < MAX_PIN_ATTEMPTS; attempt += 1) {
    expect((await confirm(wrongPin, `attempt-${attempt}`)).status).toBe(401);
  }
  const locked = await confirm(validPin, 'locked');
  expect(locked.status).toBe(429);
  expect(locked.body.error.code).toBe('rate_limited');
  expect(verify).toHaveBeenCalledTimes(MAX_PIN_ATTEMPTS);

  // A resend in the same window keeps the wrong-attempt count.
  resendReady();
  const retried = await save(address, 'early');
  expect(retried.status).toBe(200);
  expect(retried.headers.get('idempotency-replayed')).toBeNull();
  expect(send).toHaveBeenCalledTimes(2);
  expect((await confirm(validPin, 'same-window')).status).toBe(429);

  nextWindow();
  expect((await save(address, 'next-window')).status).toBe(200);
  expect((await confirm(validPin)).status).toBe(200);
});

test('concurrent attempts cannot exceed the verification limit', async () => {
  const { save, confirm, verify } = await setup();
  expect((await save(address)).status).toBe(200);
  const attempts = await Promise.all(Array.from({ length: MAX_PIN_ATTEMPTS + 2 }, (_, index) =>
    confirm(wrongPin, `parallel-${index}`),
  ));
  expect(attempts.filter(({ status }) => status === 401)).toHaveLength(MAX_PIN_ATTEMPTS);
  expect(attempts.filter(({ status }) => status === 429)).toHaveLength(2);
  expect(verify).toHaveBeenCalledTimes(MAX_PIN_ATTEMPTS);
});

test('without a provider a persisted session can read but cannot send or verify a code', async () => {
  const users = new InMemoryUserRepository([user('owner')]);
  const token = 'jk_fixture';
  await users.createSession('owner', createHash('sha256').update(token).digest('hex'));
  const call = await serve({ users });
  expect((await call('/v1/me', token)).status).toBe(200);
  for (const [path, body] of [[emailPath, { email: address }], [verifyPath, { pin: validPin }]] as const) {
    const unavailable = await call(path, token, body, 'write');
    expect(unavailable.status).toBe(503);
    expect(unavailable.body.error.code).toBe('email_unavailable');
  }
  expect((await call('/v1/me', token)).body).toMatchObject({ email: null, email_verified: false });
});

test('a persisted session verifies a delivered code on another instance without phone auth', async () => {
  const users = new InMemoryUserRepository([user('owner')]);
  const token = 'jk_fixture';
  await users.createSession('owner', createHash('sha256').update(token).digest('hex'));
  const adapter = new FakeEmailAdapter(() => {});
  const secret = 'fixture-key-for-email-test-only-123';
  const options = { now: () => 1_200_000 };
  const shared = {
    users, now: options.now, signInAttempts: memorySignInAttempts(), signInAttemptSecret: secret,
  };
  const send = await serve({ ...shared, emailCodes: new EmailCodes(adapter, secret) });
  const verify = await serve({ ...shared, emailCodes: new EmailCodes(adapter, secret) });
  expect((await send(emailPath, token, { email: address }, 'save')).status).toBe(200);
  const pin = adapter.sent[0]!.text.match(/\b\d{6}\b/)![0];
  const result = await verify(verifyPath, token, { pin }, 'verify');
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ email_verified: true });
});

test('a failed delivery leaves the address unchanged and keeps the resend wait', async () => {
  const { call, resendReady, save, send } = await setup();
  send.mockRejectedValueOnce(new Error('fixture transport failure'));
  const failed = await save(address);
  expect(failed.status).toBe(503);
  expect(failed.body.error.code).toBe('email_unavailable');
  expect((await call('/v1/me', 'owner')).body).toMatchObject({ email: null });
  const early = await save(address);
  expect(early.status).toBe(429);
  expect(early.headers.get('Retry-After')).toBe(String(PIN_RESEND_WAIT_SECONDS));
  expect(send).toHaveBeenCalledTimes(1);
  resendReady();
  expect((await save(address)).status).toBe(200);
});

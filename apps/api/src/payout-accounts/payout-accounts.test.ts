import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { InMemoryPayoutAccountRepository } from './payout-account.repository.fake';

const path = '/v1/me/payout-account';
// A test value for this file only. It must never reach the replay store, a log or a table.
const NUMBER = '62012345678';
const account = {
  accountHolder: 'Thandi Test',
  bankCode: '250655',
  accountNumber: NUMBER,
  accountType: 'savings',
};
const open: ReturnType<typeof createApiServer>[] = [];

afterEach(() => {
  for (const server of open.splice(0)) server.close();
  vi.restoreAllMocks();
});

function setup() {
  const actors = {
    worker: { types: ['worker'], idVerified: true },
    other: { types: ['worker'], idVerified: true },
    unverified: { types: ['worker'], idVerified: false },
    client: { types: ['client'], idVerified: true },
    suspended: { types: ['worker'], idVerified: true, suspended: true },
  } as const;
  const users = new InMemoryUserRepository(
    Object.entries(actors).map(([id, actor]) => ({
      id,
      types: [...actor.types],
      adminLevel: null,
      idVerified: actor.idVerified,
      hasPayoutAccount: false,
      detailsComplete: true,
      suspended: 'suspended' in actor,
    })),
  );
  const payoutAccounts = new InMemoryPayoutAccountRepository();
  const paymentProvider = new FakePaymentProvider('test-signing-key');
  const register = vi.spyOn(paymentProvider, 'registerPayoutAccount');
  const server = createApiServer({
    users,
    payoutAccounts,
    paymentProvider,
    auth: new FakeAuthAdapter(Object.fromEntries(Object.keys(actors).map((id) => [id, id]))),
  }).listen(0, '127.0.0.1');
  open.push(server);
  const ready = once(server, 'listening');
  let sequence = 0;
  async function call(method: string, actor = 'worker', body?: unknown, key = String(++sequence)) {
    await ready;
    return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method,
      headers: {
        ...(actor && { Authorization: `Bearer ${actor}` }),
        ...(key && { 'Idempotency-Key': key }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  return { call, payoutAccounts, register };
}

test('refuses callers without payout_account.manage and requires an Idempotency-Key', async () => {
  const { call, register } = setup();
  expect((await call('POST', '', account)).status).toBe(401);
  expect((await call('GET', '')).status).toBe(401);
  for (const actor of ['client', 'unverified', 'suspended']) {
    expect((await call('POST', actor, account)).status).toBe(403);
    expect((await call('GET', actor)).status).toBe(403);
  }
  expect((await call('POST', 'worker', account, '')).status).toBe(422);
  expect((await call('PUT', 'worker', account)).status).toBe(405);
  expect(register).not.toHaveBeenCalled();
});

test('names an invalid field without echoing any value', async () => {
  const { call, register } = setup();
  const bad = [
    ['accountHolder', { accountHolder: 'T' }],
    ['accountHolder', { accountHolder: 'T'.repeat(101) }],
    ['bankCode', { bankCode: '25' }],
    ['bankCode', { bankCode: '12345678901' }],
    ['bankCode', { bankCode: 'ABC123' }],
    ['accountNumber', { accountNumber: '12345' }],
    ['accountNumber', { accountNumber: '12345678901234567' }],
    ['accountNumber', { accountNumber: '6201 2345 678' }],
    ['accountType', { accountType: 'current' }],
  ] as const;
  for (const [field, patch] of bad) {
    const response = await call('POST', 'worker', { ...account, ...patch });
    const text = await response.text();
    expect(response.status).toBe(422);
    expect(JSON.parse(text).error.details).toEqual({ field });
    expect(text).not.toContain(NUMBER);
    for (const value of Object.values(patch)) expect(text).not.toContain(String(value));
  }
  expect((await call('POST', 'worker', 'nope')).status).toBe(422);
  expect(register).not.toHaveBeenCalled();
});

test('sends the details to the provider and stores only its token', async () => {
  const { call, payoutAccounts, register } = setup();
  const empty = await call('GET');
  expect(await empty.json()).toEqual({ exists: false, updatedAt: null });

  const response = await call('POST', 'worker', account);
  expect(response.status).toBe(200);
  const saved = (await response.json()) as { updatedAt: string };
  expect(saved).toEqual({ saved: true, updatedAt: expect.any(String) });
  expect(register).toHaveBeenCalledOnce();
  expect(register.mock.calls[0]![0]).toMatchObject({ reference: 'worker', details: account });

  const token = (await register.mock.results[0]!.value).token as string;
  expect(token).toMatch(/^tok_/);
  expect(payoutAccounts.tokens.get('worker')).toBe(token);
  expect(JSON.stringify([...payoutAccounts.tokens])).not.toContain(NUMBER);

  const status = await call('GET');
  expect(status.headers.get('Cache-Control')).toBe('no-store');
  const text = await status.text();
  expect(JSON.parse(text)).toEqual({ exists: true, updatedAt: saved.updatedAt });
  expect(text).not.toContain(token);
  // Another worker still has none.
  expect(await (await call('GET', 'other')).json()).toEqual({ exists: false, updatedAt: null });
});

test('replace keeps one row and retries with the same key reach the provider once', async () => {
  const { call, payoutAccounts, register } = setup();
  expect((await call('POST', 'worker', account, 'same')).status).toBe(200);
  const replay = await call('POST', 'worker', account, 'same');
  expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
  expect(await replay.json()).toMatchObject({ saved: true });
  expect(register).toHaveBeenCalledOnce();
  expect(
    (await call('POST', 'worker', { ...account, accountNumber: '62099999999' }, 'same')).status,
  ).toBe(409);

  const first = payoutAccounts.tokens.get('worker');
  expect((await call('POST', 'worker', { ...account, accountNumber: '62099999999' })).status).toBe(
    200,
  );
  expect(register).toHaveBeenCalledTimes(2);
  expect(payoutAccounts.tokens.size).toBe(1);
  expect(payoutAccounts.tokens.get('worker')).not.toBe(first);
});

test('a provider failure returns 502 and stores nothing, and the same key can be retried', async () => {
  const { call, payoutAccounts, register } = setup();
  register.mockRejectedValueOnce(new Error(`provider said no to ${NUMBER}`));
  const failed = await call('POST', 'worker', account, 'retry');
  const text = await failed.text();
  expect(failed.status).toBe(502);
  expect(JSON.parse(text).error.code).toBe('provider_unavailable');
  expect(text).not.toContain(NUMBER);
  expect(payoutAccounts.tokens.size).toBe(0);
  expect((await call('POST', 'worker', account, 'retry')).status).toBe(200);
  expect(payoutAccounts.tokens.size).toBe(1);
});

test('the account number never reaches the replay store or the console', async () => {
  const stored: unknown[] = [];
  const set = Map.prototype.set;
  vi.spyOn(Map.prototype, 'set').mockImplementation(function (
    this: Map<unknown, unknown>,
    key,
    value,
  ) {
    stored.push(key, value);
    return set.call(this, key, value);
  });
  const output: unknown[][] = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void output.push(args));
  }
  const { call, register } = setup();
  register.mockRejectedValueOnce(new Error(`provider said no to ${NUMBER}`));
  await call('POST', 'worker', account, 'first');
  await call('POST', 'worker', account, 'second');
  await call('POST', 'worker', account, 'second');
  await call('POST', 'worker', { ...account, accountNumber: 'abc' });
  await call('GET');

  const settled = await Promise.all(
    stored.map((item) => Promise.resolve(item).catch(() => 'rejected')),
  );
  const seen = (value: unknown) =>
    JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? String(v) : v)) ?? '';
  expect(stored.length).toBeGreaterThan(0);
  expect(seen(settled)).not.toContain(NUMBER);
  expect(seen(output)).not.toContain(NUMBER);
});

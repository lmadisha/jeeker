import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryAdminOverviewRepository } from '../admin-overview/overview.repository.fake';
import { InMemoryLedgerRepository } from '../ledger/ledger.repository.fake';
import { createApiServer } from '../server';
import { InMemoryReconciliationRepository } from './reconciliation.repository.fake';

const secret = 'test-scheduler-credential';
const reference = '40000000-0000-4000-8000-000000000121';
const from = '2026-12-11T00:00:00.000Z';
const to = '2026-12-12T00:00:00.000Z';
const at = '2026-12-11T16:00:00.000Z';
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function fixture(tasksSecret: string | null = secret) {
  const roles = ['finance', 'super_admin', 'support', 'moderator', 'suspended'] as const;
  const paymentProvider = new FakePaymentProvider('test-provider-key');
  const ledger = new InMemoryLedgerRepository(() => new Date(at));
  const reconciliation = new InMemoryReconciliationRepository(ledger);
  const server = createApiServer({
    tasksSecret: tasksSecret ?? undefined,
    now: () => Date.parse('2026-12-12T19:00:00Z'),
    paymentProvider,
    reconciliation,
    adminOverview: new InMemoryAdminOverviewRepository(),
    auth: new FakeAuthAdapter(Object.fromEntries(roles.map((role) => [role, role]))),
    users: new InMemoryUserRepository(roles.map((role) => ({
      id: role, types: [], idVerified: false, hasPayoutAccount: false, detailsComplete: true,
      adminLevel: role === 'suspended' ? 'finance' : role,
      suspended: role === 'suspended',
    }))),
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    ledger, paymentProvider,
    task: (key?: string, bearer?: string, query = '') => fetch(base + '/v1/tasks/reconcile' + query, {
      method: 'POST',
      headers: {
        ...(key ? { 'Idempotency-Key': key } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
    }),
    get: (path: string, role: string) => fetch(base + '/v1/admin/' + path, {
      headers: { Authorization: `Bearer ${role}` },
    }),
  };
}

test('requires machine authentication and a key and limits explicit periods', async () => {
  const { task } = await fixture();
  expect((await task('1')).status).toBe(401);
  expect((await task('1', 'finance')).status).toBe(401);
  expect((await task(undefined, secret)).status).toBe(422);
  expect((await task('1', secret, `?from=${from}`)).status).toBe(422);
  expect((await task('1', secret, `?from=2026-12-01&to=${to}`)).status).toBe(422);
  expect((await task('1', secret, `?from=${from}&to=${from}`)).status).toBe(422);
  expect((await (await fixture(null)).task('1', secret)).status).toBe(503);
});

test('shows a deliberate test-provider mismatch only to finance and super admins', async () => {
  const { task, get, ledger, paymentProvider } = await fixture();
  await ledger.append({ bookingId: reference, type: 'hold', amountCents: 1000, currency: 'ZAR', providerEventId: 'charge' });
  paymentProvider.injectTransaction({ id: 'charge', reference, type: 'charge', amount: { cents: 900, currency: 'ZAR' }, at });
  paymentProvider.injectTransaction({ id: 'end', reference, type: 'charge', amount: { cents: 900, currency: 'ZAR' }, at: to });

  const response = await task('1', secret);
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ status: 'differences', checked: 1, differences: 1 });
  expect((await task('1', secret)).headers.get('idempotency-replayed')).toBe('true');
  expect((await task('1', secret, '?from=2026-12-10&to=2026-12-11')).status).toBe(409);
  for (const role of ['finance', 'super_admin']) {
    await expect((await get('overview', role)).json()).resolves.toMatchObject({
      paymentAlerts: { date: '2026-12-11', differenceCount: 1, status: 'differences' },
    });
    await expect((await get('reconciliation/latest', role)).json()).resolves.toMatchObject({
      run: { periodFrom: from, periodTo: to },
      differences: [{ kind: 'amount_mismatch', reference, ledgerCents: 1000, providerCents: 900, currency: 'ZAR' }],
    });
  }
  for (const role of ['support', 'moderator']) {
    const overview = await get('overview', role);
    expect(overview.status).toBe(200);
    expect(await overview.json()).not.toHaveProperty('paymentAlerts');
    expect((await get('reconciliation/latest', role)).status).toBe(403);
  }
  expect((await get('reconciliation/latest', 'suspended')).status).toBe(403);

  paymentProvider.injectTransaction({ id: 'charge', reference, type: 'charge', amount: { cents: 1000, currency: 'ZAR' }, at });
  await expect((await task('2', secret, `?from=${from}&to=${to}`)).json()).resolves.toEqual({ status: 'ok', checked: 1, differences: 0 });
  await expect((await get('reconciliation/latest', 'finance')).json()).resolves.toMatchObject({ differences: [] });
});

test('records a provider failure and lets the scheduler retry with the same key', async () => {
  const { task, get, paymentProvider } = await fixture();
  vi.spyOn(paymentProvider, 'listTransactions').mockRejectedValueOnce(new Error('provider failed'));
  const failed = await task('retry', secret);
  expect(failed.status).toBe(503);
  await expect(failed.json()).resolves.toEqual({ status: 'failed', checked: 0, differences: 0 });
  await expect((await get('overview', 'finance')).json()).resolves.toMatchObject({
    paymentAlerts: { date: '2026-12-11', differenceCount: 0, status: 'failed' },
  });
  expect((await task('retry', secret)).status).toBe(200);
});

test('a failed run never overwrites a good result for the same period', async () => {
  const { task, get, paymentProvider } = await fixture();
  const query = `?from=${from}&to=${to}`;
  paymentProvider.injectTransaction({ id: 'charge', reference, type: 'charge', amount: { cents: 1000, currency: 'ZAR' }, at });
  expect((await task('good', secret, query)).status).toBe(200);
  vi.spyOn(paymentProvider, 'listTransactions').mockRejectedValueOnce(new Error('provider failed'));
  expect((await task('bad', secret, query)).status).toBe(503);
  await expect((await get('reconciliation/latest', 'finance')).json()).resolves.toMatchObject({
    run: { status: 'differences', checked: 1 },
  });
});

test('an invalid provider amount fails the run instead of returning a server error', async () => {
  const { task, paymentProvider } = await fixture();
  paymentProvider.injectTransaction({ id: 'charge', reference, type: 'charge', amount: { cents: 0, currency: 'ZAR' }, at });
  const response = await task('invalid', secret, `?from=${from}&to=${to}`);
  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toEqual({ status: 'failed', checked: 0, differences: 0 });
});

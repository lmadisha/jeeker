import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { FailedPayment } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';

const users: UserAccount[] = (['client', 'support', 'moderator', 'finance', 'super_admin', 'suspended'] as const).map((id) => ({
  id,
  types: id === 'client' ? ['client'] : [],
  idVerified: false,
  hasPayoutAccount: false,
  adminLevel: id === 'client' ? null : id === 'suspended' ? 'super_admin' : id,
  suspended: id === 'suspended',
  detailsComplete: true,
}));

const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function overview(token?: string, failed?: number | 'forbidden') {
  const countQueues = vi.fn(async () => ({ jobsInReview: 2, openDisputes: 1, pendingVerifications: 3, openReports: 4 }));
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(users.map(({ id }) => [id, id]))),
    users: new InMemoryUserRepository(users),
    adminOverview: { countQueues },
    ...(failed !== undefined && { failedPayments: {
      list: async () => failed === 'forbidden' ? failed : Array<FailedPayment>(failed).fill({} as FailedPayment),
      retry: async () => 'not_found' as const,
    } }),
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/admin/overview`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { response, countQueues };
}

test.each(['support', 'moderator', 'finance', 'super_admin'])('returns counts for %s under their actor', async (role) => {
  const { response, countQueues } = await overview(role);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  await expect(response.json()).resolves.toEqual({ queues: { jobsInReview: 2, openDisputes: 1, pendingVerifications: 3, openReports: 4 } });
  expect(countQueues).toHaveBeenCalledExactlyOnceWith(role);
});

test.each([
  [undefined, 401, 'unauthenticated'],
  ['client', 403, 'forbidden'],
  ['suspended', 403, 'account_suspended'],
] as const)('denies %s before loading any counts', async (token, status, code) => {
  const { response, countQueues } = await overview(token);
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toMatchObject({ error: { code } });
  expect(countQueues).not.toHaveBeenCalled();
});

test.each([['finance', 2], ['super_admin', 0]] as const)('tells %s the number of failed payments', async (role, count) => {
  const { response } = await overview(role, count);
  expect(await response.json()).toMatchObject({ failedPayments: count });
});

test.each([['support', 2], ['moderator', 2], ['finance', undefined], ['finance', 'forbidden']] as const)(
  'leaves the number of failed payments out for %s with %s', async (role, failed) => {
    const { response } = await overview(role, failed);
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('failedPayments');
  },
);

test('the development overview counts pending verifications', async () => {
  const { InMemoryAdminOverviewRepository } = await import('./overview.repository.fake');
  const repo = new InMemoryAdminOverviewRepository([], [], async () => 2);
  await expect(repo.countQueues()).resolves.toEqual({ jobsInReview: 0, openDisputes: 0, pendingVerifications: 2, openReports: 0 });
});

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { createApiServer } from '../server';
import { InMemoryReportRepository } from './report.repository.fake';

test('signed-in people can report users and jobs once, with a validated, retryable write', async () => {
  const [reporter, target, suspended, staff, missing] = Array.from({ length: 5 }, randomUUID) as [string, string, string, string, string];
  const users = new InMemoryUserRepository([reporter, target, suspended, staff].map((id) => ({
    id, types: id === target ? ['client'] : [], idVerified: false, suspended: id === suspended,
    detailsComplete: false, hasPayoutAccount: false, adminLevel: id === staff ? 'support' : null,
  })));
  const jobs = new InMemoryJobRepository();
  const jobInput = {
    category_id: randomUUID(), title: 'Set out tables', description: 'Tables',
    starts_at: '2030-01-01T12:00:00Z', location: { lat: 0, lng: 0 }, address: 'Fixture address',
    price_cents: 1000, currency: 'ZAR', workers_needed: 1, status: 'open',
  } as const;
  const job = await jobs.create(target, jobInput);
  const ownJob = await jobs.create(reporter, jobInput);
  const reports = new InMemoryReportRepository(users, jobs);
  const server = createApiServer({
    users, reports, auth: new FakeAuthAdapter({ reporter, target, suspended, staff }),
  }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const input = { targetType: 'user', targetId: target, reason: 'harassment' };
    async function post(body: unknown, token = 'reporter', key = randomUUID() as string) {
      const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1/reports', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
          ...(key && { 'Idempotency-Key': key }) },
        body: JSON.stringify(body),
      });
      return { status: response.status, json: await response.json() };
    }
    expect((await post(input, 'invalid')).status).toBe(401);
    expect((await post(null, 'suspended', '')).status).toBe(403);
    for (const [body, key, field] of [
      [input, '', 'idempotency_key'],
      [input, ' '.repeat(3), 'idempotency_key'],
      [{ ...input, status: 'closed' }, 'validation', 'status'],
      [{ ...input, targetType: 'profile' }, 'validation', 'targetType'],
      [{ ...input, targetId: 'bad' }, 'validation', 'targetId'],
      [{ ...input, reason: 'bad' }, 'validation', 'reason'],
      [{ ...input, reason: 'other', details: '   ' }, 'validation', 'details'],
      [{ ...input, details: 'x'.repeat(501) }, 'validation', 'details'],
      [{ ...input, details: 'hello\u0000world' }, 'validation', 'details'],
    ] as const) {
      expect(await post(body, 'reporter', key)).toMatchObject({ status: 422, json: {
        error: { code: 'validation_failed', details: { field } },
      } });
    }
    for (const targetType of ['user', 'job']) {
      expect(await post({ ...input, targetType, targetId: missing })).toMatchObject({
        status: 404, json: { error: { code: 'not_found' } },
      });
      expect(await post({ ...input, targetType, targetId: targetType === 'user' ? reporter : ownJob.id })).toMatchObject({
        status: 422, json: { error: { code: 'cannot_report_self' } },
      });
    }
    const first = await post(input, 'reporter', 'same');
    expect(first).toEqual({ status: 201, json: { report: { id: expect.any(String), status: 'open' } } });
    expect(await post(input, 'reporter', 'same')).toEqual(first);
    expect((await post({ ...input, reason: 'unsafe' }, 'reporter', 'same')).status).toBe(409);
    expect(await post({ ...input, reason: 'unsafe' })).toEqual({ ...first, status: 200 });
    const jobReport = { targetType: 'job', targetId: job.id, reason: 'other', details: ' Something happened ' };
    const concurrent = await Promise.all([post(jobReport), post(jobReport)]);
    expect(concurrent.map(({ status }) => status).sort()).toEqual([200, 201]);
    expect(concurrent[0]!.json).toEqual(concurrent[1]!.json);
    expect((await post(input, 'staff')).status).toBe(201);
  } finally {
    server.close();
  }
});

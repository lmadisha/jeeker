import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryBookingRepository } from '../bookings/booking.repository.fake';
import { InMemoryChatRepository } from '../chat/chat.repository.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { createApiServer } from '../server';
import { InMemoryBlockRepository } from './block.repository.fake';

test('block status is private and either direction prevents apply, chat, shortlist and hire', async () => {
  const client = randomUUID();
  const worker = randomUUID();
  const stranger = randomUUID();
  const suspended = randomUUID();
  const users = new InMemoryUserRepository([client, worker, stranger, suspended].map((id) => ({
    id, types: id === worker ? ['worker'] : ['client'], idVerified: true,
    phone: `fixture:${id}`,
    emailVerified: true,
    suspended: id === suspended, detailsComplete: true, hasPayoutAccount: true, adminLevel: null,
  })));
  const blocks = new InMemoryBlockRepository(users);
  const jobs = new InMemoryJobRepository([], undefined, users, [], undefined, blocks);
  const chats = new InMemoryChatRepository(jobs, users, undefined, blocks);
  const category = randomUUID();
  const input = {
    category_id: category, title: 'Fixture job', description: 'Fixture',
    starts_at: '2035-01-01T12:00:00Z', location: { lat: 0, lng: 0 }, address: 'Fixture address',
    price_cents: 1000, currency: 'ZAR', workers_needed: 1, status: 'open',
  } as const;
  const job = await jobs.create(client, input);
  const existingJob = await jobs.create(client, input);
  const unrelatedJob = await jobs.create(stranger, input);
  jobs.seedOffering(worker, category, { rate_cents: 1000, currency: 'ZAR', jobs_completed: 0, rating_avg: null });
  const application = await jobs.apply(worker, existingJob.id, null);
  if (typeof application === 'string' || 'kind' in application) throw new Error(JSON.stringify(application));
  const bookings = new InMemoryBookingRepository([{
    applicationId: application.id, jobId: existingJob.id, clientId: client, workerId: worker,
    startsAt: input.starts_at, jobStatus: 'open', applicationStatus: 'pending', priceCents: 1000, currency: 'ZAR',
  }], users, undefined, blocks);
  const server = createApiServer({
    users, blocks, jobs, chats, bookings, paymentProvider: new FakePaymentProvider(randomUUID()),
    auth: new FakeAuthAdapter({ client, worker, stranger, suspended }),
  }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    async function call(method: string, path: string, token: string, key = randomUUID() as string, body?: unknown) {
      const response = await fetch(base + path, {
        method, headers: { Authorization: 'Bearer ' + token, ...(key && { 'Idempotency-Key': key }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, json: await response.json() };
    }
    const workerBlock = '/v1/blocks/' + worker;
    const clientBlock = '/v1/blocks/' + client;
    const thread = '/v1/threads/' + application.id + '/messages';
    const review = '/v1/applications/' + application.id;
    const apply = (id: string) => call('POST', '/v1/jobs/' + id + '/applications', 'worker', undefined, {});
    const send = (token: string) => call('POST', thread, token, undefined, { body: 'Fixture message' });
    const status = (blocked: boolean) => ({ status: 200, json: { blocked } });

    expect(await call('GET', workerBlock, 'invalid')).toMatchObject({ status: 401 });
    expect(await call('PUT', workerBlock, 'suspended', '')).toMatchObject({ status: 403 });
    expect(await call('GET', workerBlock, 'client')).toEqual(status(false));
    expect(await call('PUT', clientBlock, 'client')).toMatchObject({
      status: 422, json: { error: { code: 'cannot_block_self' } },
    });
    for (const method of ['GET', 'PUT', 'DELETE']) {
      expect(await call(method, '/v1/blocks/' + randomUUID(), 'client')).toMatchObject({ status: 404 });
    }
    for (const method of ['PUT', 'DELETE']) {
      expect(await call(method, workerBlock, 'client', '')).toMatchObject({
        status: 422, json: { error: { code: 'validation_failed', details: { field: 'idempotency_key' } } },
      });
    }
    expect(await call('PUT', workerBlock, 'client', 'block')).toEqual(status(true));
    expect(await call('PUT', workerBlock, 'client', 'block')).toEqual(status(true));
    expect(await call('PUT', workerBlock, 'client')).toEqual(status(true));
    expect(await call('DELETE', workerBlock, 'client', 'block')).toMatchObject({
      status: 409, json: { error: { code: 'idempotency_conflict' } },
    });
    expect(await call('GET', workerBlock, 'client')).toEqual(status(true));
    expect(await call('GET', clientBlock, 'worker')).toEqual(status(false));
    expect(await call('DELETE', clientBlock, 'worker')).toEqual(status(false));

    expect(await call('POST', '/v1/jobs/' + job.id + '/applications', 'worker', '', {})).toMatchObject({
      status: 422, json: { error: { code: 'validation_failed', details: { field: 'idempotency_key' } } },
    });

    const blocked = { status: 409, json: { error: { code: 'blocked' } } };
    async function expectBlocked() {
      expect(await apply(job.id)).toMatchObject(blocked);
      expect(await send('worker')).toMatchObject(blocked);
      expect(await send('client')).toMatchObject(blocked);
      expect(await call('POST', review + '/shortlist', 'client', undefined, { shortlisted: true })).toMatchObject(blocked);
      expect(await call('POST', review + '/shortlist', 'client', undefined, { shortlisted: false })).toMatchObject({ status: 200 });
      expect(await call('POST', review + '/hire', 'client', undefined, {})).toMatchObject(blocked);
    }
    await expectBlocked();
    expect(await apply(unrelatedJob.id)).toMatchObject({ status: 201 });
    expect(await call('GET', thread, 'worker')).toMatchObject({ status: 200, json: { messages: [] } });
    expect(await call('PUT', clientBlock, 'worker')).toEqual(status(true));
    expect(await call('DELETE', workerBlock, 'client', 'unblock')).toEqual(status(false));
    expect(await call('DELETE', workerBlock, 'client', 'unblock')).toEqual(status(false));
    await expectBlocked();
    expect(await call('DELETE', clientBlock, 'worker')).toEqual(status(false));
    expect(await apply(job.id)).toMatchObject({ status: 201 });
    expect(await send('worker')).toMatchObject({ status: 201 });
    expect(await call('POST', review + '/shortlist', 'client', undefined, { shortlisted: true })).toMatchObject({ status: 200 });
    expect(await call('POST', review + '/hire', 'client', undefined, {})).toMatchObject({ status: 201 });
  } finally {
    server.close();
  }
});

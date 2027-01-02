import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { NOTIFICATIONS_PAGE_SIZE, type NotificationsPage } from '@jeeker/shared';
import { afterEach, expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakePushAdapter } from '../adapters/push.fake';
import { InMemoryBookingRepository } from '../bookings/booking.repository.fake';
import { InMemoryChatRepository } from '../chat/chat.repository.fake';
import { InMemoryDeviceRepository } from '../devices/device.repository.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { createApiServer } from '../server';
import { createNoticePush, parseNoticeCursor, pushText } from './notification.repository';
import { InMemoryNotificationRepository } from './notification.repository.fake';

const CATEGORY = '00000000-0000-4000-8000-0000000000c1';
const APPLICATION = '00000000-0000-4000-8000-000000000123';
const open: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  for (const server of open.splice(0)) server.close();
});

function fixtureUsers() {
  return new InMemoryUserRepository(['client', 'worker', 'stranger', 'suspended'].map((id) => ({
    id, firstName: id, types: [id === 'worker' ? 'worker' : 'client'], idVerified: true,
    suspended: id === 'suspended', detailsComplete: true, hasPayoutAccount: false, adminLevel: null, phone: `fixture:${id}`, emailVerified: true,
  })));
}

async function setup() {
  const users = fixtureUsers();
  const push = new FakePushAdapter();
  const devices = new InMemoryDeviceRepository();
  await devices.register('client', { token: 'ExponentPushToken[client]', platform: 'android' }, null);
  await devices.register('worker', { token: 'ExponentPushToken[worker]', platform: 'ios' }, null);
  const notifications = new InMemoryNotificationRepository(createNoticePush(devices, push));
  const jobs = new InMemoryJobRepository([{ id: CATEGORY, name: 'Setup', needs_review: false }], undefined, users, [], notifications);
  const job = await jobs.create('client', {
    category_id: CATEGORY, title: 'Set out tables', description: 'Tables', starts_at: '2030-01-01T12:00:00Z',
    location: { lat: 0, lng: 0 }, address: 'Private address', price_cents: 1000, currency: 'ZAR', workers_needed: 1, status: 'open',
  });
  jobs.seedOffering('worker', CATEGORY, {} as never);
  const chats = new InMemoryChatRepository(jobs, users, notifications);
  const server = createApiServer({
    users, jobs, chats, devices, push, notifications,
    auth: new FakeAuthAdapter({ client: 'client', worker: 'worker', stranger: 'stranger', suspended: 'suspended' }),
  }).listen(0, '127.0.0.1');
  open.push(server);
  await once(server, 'listening');
  let n = 0;
  async function call(method: string, path: string, token?: string, body?: unknown, key = `k${++n}`) {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(key && { 'Idempotency-Key': key }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, cache: response.headers.get('cache-control'), json: await response.json().catch(() => null) as NotificationsPage & { error?: { code: string } } };
  }
  const list = (token: string, query = '') => call('GET', `/v1/notifications${query}`, token);
  return { call, list, jobs, job, chats, notifications, push, users };
}

test('a new application tells the job client, with one push that opens the applicants screen', async () => {
  const { jobs, job, list, push } = await setup();
  expect(await jobs.apply('worker', job.id, null)).toMatchObject({ status: 'pending' });
  const { status, cache, json } = await list('client');
  expect(status).toBe(200);
  expect(cache).toBe('no-store');
  expect(json).toMatchObject({ unread: 1, next_cursor: null, notifications: [{
    kind: 'application', path: `/jobs/${job.id}/applicants`, params: { job_title: 'Set out tables' }, read_at: null,
  }] });
  expect((await list('worker')).json).toMatchObject({ unread: 0, notifications: [] });
  expect(push.messages).toHaveLength(1);
  expect(push.messages[0]).toMatchObject({
    to: 'ExponentPushToken[client]', title: 'New application', data: { path: `/jobs/${job.id}/applicants` },
  });
});

test('hiring tells the worker with the booking path', async () => {
  const notifications = new InMemoryNotificationRepository();
  const bookings = new InMemoryBookingRepository([{
    applicationId: 'app1', jobId: 'job1', clientId: 'client', workerId: 'worker', jobStatus: 'open',
    applicationStatus: 'pending', priceCents: 1000, currency: 'ZAR', startsAt: '2030-01-01T12:00:00Z',
    job: { title: 'Paint a fence', starts_at: '2030-01-01T12:00:00.000Z', area: null, address: null },
  }], fixtureUsers(), notifications);
  const booking = await bookings.hire('client', 'app1');
  if (typeof booking === 'string') throw new Error(booking);
  expect((await notifications.list('worker', null)).notifications).toMatchObject([
    { kind: 'hire', path: `/bookings/${booking.id}`, params: { job_title: 'Paint a fence' } },
  ]);
  expect((await notifications.list('client', null)).notifications).toEqual([]);
});

test('a message tells the other party, and a burst is one entry and one push until it is read', async () => {
  const { chats, jobs, job, list, call, push } = await setup();
  jobs.applications.push({ id: APPLICATION, job_id: job.id, worker_id: 'worker', status: 'pending', created_at: job.created_at } as never);
  push.messages.length = 0;
  const message = 'Please meet at 123 Example Street.';
  await chats.sendMessage('client', APPLICATION, message, 'a');
  await chats.sendMessage('client', APPLICATION, 'second', 'b');
  const { json } = await list('worker');
  expect(json).toMatchObject({ unread: 1, notifications: [{ kind: 'message', path: `/chats/${APPLICATION}` }] });
  expect(JSON.stringify(json)).not.toContain(message);
  expect(push.messages).toHaveLength(1);
  expect(push.messages[0]).toMatchObject({
    to: 'ExponentPushToken[worker]', body: 'You have a new message about Set out tables.',
    data: { path: `/chats/${APPLICATION}` },
  });
  expect((await list('client')).json.notifications).toEqual([]);

  expect((await call('POST', '/v1/notifications/read', 'worker', { ids: [json.notifications[0]!.id] })).status).toBe(204);
  await chats.sendMessage('client', APPLICATION, 'third', 'c');
  expect((await list('worker')).json).toMatchObject({ unread: 1 });
  expect((await list('worker')).json.notifications).toHaveLength(2);
  expect(push.messages).toHaveLength(2);
});

test('push text uses the localized templates', () => {
  expect(pushText({ userId: 'u', kind: 'payment', path: '/bookings/x', params: { job_title: 'Mow lawn' } }))
    .toEqual({ title: 'Payment confirmed', body: 'The payment for Mow lawn is secured.' });
  expect(pushText({ userId: 'u', kind: 'hire', path: '/bookings/x', params: {} }).body).toContain('your job');
  expect(parseNoticeCursor('2030-01-01T00:00:00.000001Z_00000000-0000-4000-8000-000000000001')).not.toBeNull();
  expect(parseNoticeCursor('nope')).toBeNull();
});

test('lists newest first in pages of 30 and reads only your own', async () => {
  const { list, notifications } = await setup();
  for (let i = 0; i < NOTIFICATIONS_PAGE_SIZE + 5; i++) {
    await notifications.add({ userId: 'worker', kind: 'payment', path: `/bookings/b${i}`, params: {} });
  }
  await notifications.add({ userId: 'client', kind: 'payment', path: '/bookings/other', params: {} });
  const first = (await list('worker')).json;
  expect(first.notifications).toHaveLength(NOTIFICATIONS_PAGE_SIZE);
  expect(first.unread).toBe(NOTIFICATIONS_PAGE_SIZE + 5);
  expect(first.notifications[0]!.path).toBe(`/bookings/b${NOTIFICATIONS_PAGE_SIZE + 4}`);
  expect(first.next_cursor).toBeTruthy();
  const second = (await list('worker', `?before=${encodeURIComponent(first.next_cursor!)}`)).json;
  expect(second.notifications.map((n) => n.path)).toEqual(['b4', 'b3', 'b2', 'b1', 'b0'].map((b) => `/bookings/${b}`));
  expect(second.next_cursor).toBeNull();
  expect((await list('worker', '?before=bad')).status).toBe(422);
});

test('marks read by ids or all, needs a key and a session, and never touches other people', async () => {
  const { call, list, notifications } = await setup();
  for (const [i, userId] of ['worker', 'worker', 'client'].entries()) {
    await notifications.add({ userId, kind: 'payment', path: `/bookings/b${i}`, params: {} });
  }
  const ids = notifications.rows.map(({ id }) => id);
  expect((await call('POST', '/v1/notifications/read', undefined, { all: true })).status).toBe(401);
  expect((await call('POST', '/v1/notifications/read', 'worker', { all: true }, '')).status).toBe(422);
  for (const body of [{}, { ids: [] }, { ids: ['nope'] }, { ids: 'x' }, { all: false }, { all: true, ids: ids.slice(0, 1) }]) {
    expect((await call('POST', '/v1/notifications/read', 'worker', body)).status).toBe(422);
  }
  expect((await call('POST', '/v1/notifications/read', 'worker', { ids: [ids[0], ids[2]] })).status).toBe(204);
  expect((await list('worker')).json.unread).toBe(1);
  expect((await list('client')).json.unread).toBe(1);
  expect((await call('POST', '/v1/notifications/read', 'worker', { all: true })).status).toBe(204);
  expect((await list('worker')).json.unread).toBe(0);
  expect((await list('client')).json.unread).toBe(1);
  expect((await call('GET', '/v1/notifications/read', 'worker')).status).toBe(405);
  expect((await call('POST', '/v1/notifications', 'worker', {})).status).toBe(405);
});

test('retrying mark all leaves notifications that arrived after the original request unread', async () => {
  const { call, list, notifications } = await setup();
  const markAll = () => call('POST', '/v1/notifications/read', 'worker', { all: true }, 'mark-all');
  await notifications.add({ userId: 'worker', kind: 'payment', path: '/bookings/first', params: {} });
  expect((await markAll()).status).toBe(204);
  expect((await list('worker')).json.unread).toBe(0);

  await notifications.add({ userId: 'worker', kind: 'payment', path: '/bookings/new', params: {} });
  expect((await markAll()).status).toBe(204);
  expect((await list('worker')).json).toMatchObject({
    unread: 1, notifications: [{ path: '/bookings/new', read_at: null }, { path: '/bookings/first' }],
  });
});

test('a suspended account can neither read nor mark read, and a missing store is 503', async () => {
  const { list, call } = await setup();
  expect((await list('suspended')).status).toBe(403);
  expect((await call('POST', '/v1/notifications/read', 'suspended', { all: true })).status).toBe(403);
  expect((await list('nobody')).status).toBe(401);
  const server = createApiServer({ auth: new FakeAuthAdapter({ a: 'a' }), users: new InMemoryUserRepository([{
    id: 'a', types: ['client'], adminLevel: null, idVerified: false, hasPayoutAccount: false, detailsComplete: true, suspended: false,
  }]) }).listen(0, '127.0.0.1');
  open.push(server);
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/notifications`, {
    headers: { Authorization: 'Bearer a' },
  });
  expect(response.status).toBe(503);
});

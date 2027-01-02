import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakePushAdapter } from '../adapters/push.fake';
import { createApiServer } from '../server';
import { InMemoryDeviceRepository } from './device.repository.fake';

const path = '/v1/me/devices';
const token = 'ExponentPushToken[synthetic-token]';
const device = { token, platform: 'android' };
const open: ReturnType<typeof createApiServer>[] = [];

afterEach(() => {
  for (const server of open.splice(0)) server.close();
});

function setup(push = new FakePushAdapter()) {
  const users = new InMemoryUserRepository(['alice', 'bob', 'suspended'].map((id) => ({
    id, types: [], adminLevel: null, idVerified: false, hasPayoutAccount: false,
    detailsComplete: false, suspended: id === 'suspended',
  })));
  const devices = new InMemoryDeviceRepository();
  let now = 100_000;
  const server = createApiServer({
    users, devices, push, now: () => now,
    auth: new FakeAuthAdapter({ alice: 'alice', bob: 'bob', suspended: 'suspended' }),
  }).listen(0, '127.0.0.1');
  open.push(server);
  const ready = once(server, 'listening');
  let sequence = 0;
  async function call(method: string, url = path, actor = 'alice', body?: unknown, key = String(++sequence)) {
    await ready;
    return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${url}`, {
      method,
      headers: {
        ...(actor && { Authorization: `Bearer ${actor}` }),
        ...(key && { 'Idempotency-Key': key }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  return { call, users, devices, push, advance: () => { now += 60_000; } };
}

test('a registration carries the digest of its session, and nothing of it shows', async () => {
  const { call, users, devices } = setup();
  const session = 'jk_synthetic-session';
  const digest = createHash('sha256').update(session).digest('hex');
  await users.createSession('alice', digest);
  const register = vi.spyOn(devices, 'register');
  const logs = (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
  try {
    const reply = await call('PUT', path, session, device);
    expect(reply.status).toBe(204);
    expect(register).toHaveBeenLastCalledWith('alice', device, digest);
    const shown = JSON.stringify([[...reply.headers], await reply.text(), ...logs.map((log) => log.mock.calls)]);
    for (const secret of [session, digest]) expect(shown).not.toContain(secret);

    expect((await call('PUT', path, 'bob', device)).status).toBe(204);
    expect(register).toHaveBeenLastCalledWith('bob', device, null);
  } finally {
    for (const log of logs) log.mockRestore();
  }
});

test('validates session, permissions, input and the replay key', async () => {
  const { call } = setup();
  expect((await call('PUT', path, '', device)).status).toBe(401);
  expect((await call('PUT', path, 'suspended', device)).status).toBe(403);
  expect((await call('POST', path + '/test', 'suspended')).status).toBe(403);
  expect((await call('PUT', path, 'alice', device, '')).status).toBe(422);
  expect((await call('POST', path + '/test', 'alice', undefined, '')).status).toBe(422);
  expect((await call('DELETE', path + '/' + encodeURIComponent(token), 'alice', undefined, '')).status).toBe(422);
  expect((await call('PUT', path, 'alice', { ...device, token: 'bad' })).status).toBe(422);
  expect((await call('PUT', path, 'alice', { ...device, token: `ExpoPushToken[${'a'.repeat(200)}]` })).status).toBe(422);
  expect((await call('PUT', path, 'alice', { ...device, platform: 'web' })).status).toBe(422);
  expect((await call('DELETE', path + '/%ZZ')).status).toBe(422);
});

test('moves a token between accounts and only lets its owner delete it', async () => {
  const { call, devices } = setup();
  const url = path + '/' + encodeURIComponent(token);
  expect((await call('PUT', path, 'alice', device, 'register')).status).toBe(204);
  expect((await call('PUT', path, 'alice', { ...device, platform: 'ios' }, 'register')).status).toBe(409);
  expect((await call('PUT', path, 'bob', device)).status).toBe(204);
  expect((await call('PUT', path, 'alice', device, 'register')).headers.get('Idempotency-Replayed')).toBe('true');
  expect(await devices.list('alice')).toEqual([]);
  expect((await call('DELETE', url, 'alice')).status).toBe(204);
  expect(await devices.list('bob')).toEqual([token]);
  expect((await call('DELETE', url, 'bob')).status).toBe(204);
  expect((await call('DELETE', url, 'bob')).status).toBe(204);
  await devices.register('suspended', { token, platform: 'ios' }, null);
  expect((await call('DELETE', url, 'suspended')).status).toBe(204);
  expect(await devices.list('suspended')).toEqual([]);
});

test('sends only to the caller, replays concurrent requests and enforces a per-user cooldown', async () => {
  const { call, push, advance } = setup();
  await call('PUT', path, 'alice', device);
  await call('PUT', path, 'bob', { ...device, token: 'ExpoPushToken[other]' });
  const url = path + '/test';
  const send = () => call('POST', url, 'alice', undefined, 'same-test');
  const replies = await Promise.all([send(), send()]);
  for (const reply of replies) expect(await reply.json()).toEqual({ sent: 1 });
  expect(push.messages).toMatchObject([{ to: token, title: 'Jeeker test notification' }]);
  const cooldown = await call('POST', url);
  expect(cooldown.status).toBe(429);
  expect(cooldown.headers.get('Retry-After')).toBe('60');
  expect(await cooldown.json()).toMatchObject({ error: { code: 'rate_limited' } });
  expect(await (await call('POST', url, 'bob')).json()).toEqual({ sent: 1 });
  advance();
  expect(await (await call('POST', url)).json()).toEqual({ sent: 1 });
});

test('prunes only unregistered tokens and swallows a provider exception without exposing it', async () => {
  const push = new FakePushAdapter();
  const send = vi.spyOn(push, 'send')
    .mockResolvedValueOnce(['device_not_registered', 'accepted'])
    .mockRejectedValueOnce(new Error('private provider response'));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { call, devices, advance } = setup(push);
    const valid = 'ExpoPushToken[valid]';
    await call('PUT', path, 'alice', device);
    await call('PUT', path, 'alice', { ...device, token: valid });
    expect(await (await call('POST', path + '/test')).json()).toEqual({ sent: 1 });
    expect(await devices.list('alice')).toEqual([valid]);
    advance();
    expect(await (await call('POST', path + '/test')).json()).toEqual({ sent: 0 });
    expect(await devices.list('alice')).toEqual([valid]);
    expect(log.mock.calls).toEqual([['Push provider request failed']]);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
  }
});

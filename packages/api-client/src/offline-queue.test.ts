import { expect, test, vi } from 'vitest';

import { ApiError, applyToJob, createApiOfflineQueue, type FetchLike, type OfflineQueueStorage } from './index';

const baseUrl = 'https://api.example.test';

function setup() {
  const disk = new Map<string, Map<string, string>>();
  function records(scope: string) {
    if (!disk.has(scope)) disk.set(scope, new Map());
    return disk.get(scope)!;
  }
  const storage: OfflineQueueStorage = {
    list: (scope) => [...records(scope).values()],
    write: (scope, key, value) => { records(scope).set(key, value); },
    remove: (scope, key) => { records(scope).delete(key); },
    clear: (scope) => { disk.delete(scope); },
  };
  let online = false;
  const fetch = vi.fn<FetchLike>(async () => ({
    ok: true,
    status: 201,
    json: async () => ({ application: { id: 'application' }, message: { id: 'message' }, booking: { id: 'booking' } }),
  }));
  const client = (token = 'token-a') => ({ baseUrl, getToken: () => token, fetch });
  const open = (scope = 'scope-a', token = 'token-a') => createApiOfflineQueue(client(token), scope, storage, () => !online);
  const reconnect = () => { online = true; };
  return { client, disk, fetch, open, reconnect, storage };
}

const apply = { kind: 'apply', target: 'job', note: 'I can help', key: 'apply-key' } as const;
const message = { kind: 'sendMessage', target: 'application', body: 'I can help', key: 'chat-key' } as const;
const completion = { kind: 'markDone', target: 'booking', key: 'completion-key' } as const;

test('restores all three offline actions and drains each once with its original key and body', async () => {
  const { open, fetch, reconnect, disk } = setup();
  const original = open();
  for (const action of [apply, message, completion]) await original.submit(action, vi.fn());
  await original.submit({ ...apply, key: 'second-apply-key' }, vi.fn());
  expect(fetch).not.toHaveBeenCalled();
  expect(JSON.stringify([...disk.get('scope-a')!.values()])).not.toContain('token-a');

  const restored = open();
  expect(restored.getSnapshot().waiting.map((action) => action.key)).toEqual([apply.key, message.key, completion.key]);
  reconnect();
  await Promise.all([restored.drain(), restored.drain(), restored.drain()]);

  expect(fetch.mock.calls.map(([url, init]) => [url.slice(baseUrl.length), init.headers['Idempotency-Key'], JSON.parse(String(init.body ?? '{}'))])).toEqual([
    ['/v1/jobs/job/applications', apply.key, { note: 'I can help' }],
    ['/v1/threads/application/messages', message.key, { body: 'I can help' }],
    ['/v1/bookings/booking/mark-done', completion.key, {}],
  ]);
  expect(restored.getSnapshot().waiting).toEqual([]);
  expect(open().getSnapshot().waiting).toEqual([]);
});

test('under a cross-tab lock a second queue observes the first drain and sends no duplicate', async () => {
  const { open, fetch, reconnect, storage } = setup();
  let previous = Promise.resolve();
  storage.withLock = (_scope, work) => {
    previous = previous.then(work);
    return previous;
  };
  const firstTab = open();
  await firstTab.submit(apply, vi.fn());
  const otherTab = open();
  reconnect();
  await Promise.all([firstTab.drain(), otherTab.drain()]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(otherTab.getSnapshot().waiting).toEqual([]);
});

test.each(['request', 'response body'])('keeps the same key when the %s is interrupted', async (failure) => {
  const { client, open, fetch, reconnect } = setup();
  const queue = open();
  reconnect();
  if (failure === 'request') fetch.mockRejectedValueOnce(new TypeError('lost response'));
  else fetch.mockResolvedValueOnce({
    ok: true, status: 201, json: async () => { throw new TypeError('lost response body'); },
  });
  await expect(queue.submit(apply, () => applyToJob(client(), apply.target, { note: apply.note }, apply.key))).resolves.toBeUndefined();
  await queue.drain();

  expect(fetch.mock.calls.map(([, init]) => init.headers['Idempotency-Key'])).toEqual([apply.key, apply.key]);
  expect(queue.getSnapshot().waiting).toEqual([]);
});

test('keeps a temporary failure waiting, then persists a final refusal without the write body', async () => {
  const { open, fetch, reconnect, disk } = setup();
  const queue = open();
  await queue.submit(apply, vi.fn());
  reconnect();
  fetch.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
  await queue.drain();
  expect(queue.getSnapshot().waiting).toEqual([expect.objectContaining(apply)]);

  fetch.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: { code: 'job_not_open' } }) });
  await queue.drain();
  const reopened = open();
  expect(reopened.getSnapshot()).toMatchObject({ waiting: [], refused: [{ key: apply.key, code: 'job_not_open' }] });
  expect(JSON.stringify([...disk.get('scope-a')!.values()])).not.toContain(apply.note);
  await reopened.drain();
  expect(fetch).toHaveBeenCalledTimes(2);
  reopened.dismiss(apply.key);
  expect(open().getSnapshot().refused).toEqual([]);
});

test('refuses unallowlisted writes and does not claim that failed storage queued anything', async () => {
  const { open, storage } = setup();
  const queue = open();
  await expect(queue.submit({ ...completion, kind: 'confirm' } as unknown as typeof completion, vi.fn())).rejects.toBeInstanceOf(ApiError);
  storage.write = () => { throw new Error('quota'); };
  await expect(queue.submit(message, vi.fn())).rejects.toMatchObject({ code: 'offline_queue_unavailable' });
  expect(queue.getSnapshot().waiting).toEqual([]);
});

test('isolates sessions and cannot restore or continue after sign-out during replay', async () => {
  const { open, fetch, reconnect } = setup();
  const old = open();
  await old.submit(apply, vi.fn());
  await old.submit(message, vi.fn());
  const replacement = open('scope-b', 'token-b');
  expect(replacement.getSnapshot().waiting).toEqual([]);
  reconnect();
  let complete!: (response: Awaited<ReturnType<FetchLike>>) => void;
  fetch.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
  const draining = old.drain();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  old.clear();
  complete({ ok: true, status: 201, json: async () => ({ application: { id: 'accepted' } }) });
  await draining;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(open().getSnapshot().waiting).toEqual([]);
  expect(old.getSnapshot().sent).toEqual([]);
});

test('queues a new message behind waiting messages for the same thread', async () => {
  const { open, fetch, reconnect } = setup();
  const queue = open();
  await queue.submit(message, vi.fn());
  reconnect();
  const online = vi.fn();
  await expect(queue.submit({ ...message, key: 'later-key', body: 'Second' }, online)).resolves.toBeUndefined();
  await queue.submit({ ...message, target: 'other-thread', key: 'other-key' }, online);
  expect(online).toHaveBeenCalledOnce();
  await queue.drain();
  expect(fetch.mock.calls.map(([, init]) => init.headers['Idempotency-Key'])).toEqual([message.key, 'later-key']);
});

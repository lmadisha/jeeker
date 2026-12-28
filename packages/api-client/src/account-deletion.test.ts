import { expect, test, vi } from 'vitest';

import { createAccountDeletion, type FetchLike } from '.';

function response(status: number, code?: string) {
  return { ok: status === 200, status, json: async () => code ? { error: { code } } : { deleted: true } };
}

function setup(fetch: FetchLike) {
  let stored: string | null = 'original-session';
  const save = vi.fn((value: string) => { stored = value; });
  const forget = vi.fn(() => { stored = null; });
  const create = () => createAccountDeletion({ baseUrl: 'https://api.example.test', fetch }, { save, forget });
  return { create, read: () => stored, save, forget };
}

test('persists only the confirmed intent before sending and retries its same request after reload', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(response(503, 'account_deletion_cleanup_pending'))
    .mockResolvedValueOnce(response(503, 'account_deletion_unavailable'))
    .mockResolvedValueOnce(response(200));
  const storage = setup(fetch);
  const first = storage.create();

  expect(first.restore(storage.read())).toBe('original-session');
  expect(fetch).not.toHaveBeenCalled();
  await first.confirm('original-session');
  expect(storage.save.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[0]!);
  expect(first.snapshot()).toBe('pending');
  expect(await first.dismiss(vi.fn())).toBe(false);

  const reopened = storage.create();
  expect(reopened.restore(storage.read())).toBeNull();
  expect(reopened.snapshot()).toBe('pending');
  expect(fetch).toHaveBeenCalledOnce();

  await reopened.retry();
  expect(reopened.snapshot()).toBe('pending');
  expect(await reopened.dismiss(vi.fn())).toBe(false);
  await reopened.retry();
  expect(fetch.mock.calls[0]).toEqual(fetch.mock.calls[1]);
  expect(fetch.mock.calls[0]).toEqual(fetch.mock.calls[2]);
  expect(fetch).toHaveBeenLastCalledWith('https://api.example.test/v1/me/delete', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer original-session',
      'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/),
      'Content-Type': 'application/json',
    },
    body: '{"confirm":true}',
  });
  expect(reopened.snapshot()).toBe('complete');
  expect(storage.forget).toHaveBeenCalledOnce();
  expect(storage.read()).toBeNull();
});

test('completion clears the latest receipt for the same intent and its original offline scope', async () => {
  let complete!: (value: ReturnType<typeof response>) => void;
  const fetch = vi.fn<FetchLike>(() => new Promise((resolve) => { complete = resolve; }));
  const storage = setup(fetch);
  const deletion = storage.create();
  const pending = deletion.confirm('original-session', 'offline-scope');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const receipt = storage.read()!;
  const pendingReceipt = receipt.slice(0, -1) + ',"state":"pending"}';
  storage.save(pendingReceipt);
  expect(deletion.restore(pendingReceipt)).toBeNull();
  expect(deletion.snapshot()).toBe('running');

  complete(response(200));
  await pending;
  expect(storage.forget).toHaveBeenCalledWith(pendingReceipt, 'offline-scope');
  expect(deletion.snapshot()).toBe('complete');
  expect(storage.read()).toBeNull();
});

test('a booking conflict keeps the session and a newly confirmed intent has a fresh key', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(response(409, 'account_deletion_bookings_open'))
    .mockResolvedValueOnce(response(503, 'account_deletion_unavailable'))
    .mockResolvedValueOnce(response(200));
  const storage = setup(fetch);
  const deletion = storage.create();

  await deletion.confirm('original-session');
  expect(deletion.snapshot()).toBe('blocked');
  await deletion.retry();
  expect(fetch).toHaveBeenCalledOnce();
  const restore = vi.fn();
  expect(await deletion.dismiss(restore)).toBe(true);
  expect(restore).toHaveBeenCalledWith('original-session');
  expect(storage.read()).toBe('original-session');

  await deletion.confirm('original-session');
  expect(deletion.snapshot()).toBe('unavailable');
  expect(fetch.mock.calls[0]?.[1].headers['Idempotency-Key']).not.toBe(fetch.mock.calls[1]?.[1].headers['Idempotency-Key']);

  await deletion.retry();
  expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[2]);
  expect(deletion.snapshot()).toBe('complete');
});

test('an ambiguous offline response retains retry access and does not allow another intent', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(response(401, 'unauthenticated'));
  const storage = setup(fetch);
  const deletion = storage.create();

  await deletion.confirm('original-session');
  expect(deletion.snapshot()).toBe('offline');
  expect(await deletion.dismiss(vi.fn())).toBe(false);
  await deletion.confirm('original-session');
  expect(fetch).toHaveBeenCalledOnce();
  await deletion.retry();
  expect(fetch.mock.calls[0]).toEqual(fetch.mock.calls[1]);
  expect(deletion.snapshot()).toBe('expired');
  expect(storage.read()).toBeNull();
});

test('does not send without storing the retry credential or report success from an invalid response', async () => {
  const fetch = vi.fn<FetchLike>().mockResolvedValue({ ok: true, status: 200, json: async () => null });
  const storage = setup(fetch);
  storage.save.mockImplementationOnce(() => { throw new Error('storage unavailable'); });
  const deletion = storage.create();
  await deletion.confirm('original-session');
  expect(deletion.snapshot()).toBe('storage');
  expect(fetch).not.toHaveBeenCalled();
  await deletion.retry();
  expect(deletion.snapshot()).toBe('unknown');
  expect(storage.forget).not.toHaveBeenCalled();
});

test('a restored refusal cannot be retried and malformed stored values do not throw', async () => {
  const fetch = vi.fn<FetchLike>().mockResolvedValueOnce(response(409, 'account_deletion_bookings_open'));
  const storage = setup(fetch);
  await storage.create().confirm('original-session');
  const stored = storage.read()!;
  expect(storage.create().restore(stored.slice(0, -1))).toBeNull();

  const reopened = storage.create();
  expect(reopened.restore(stored)).toBeNull();
  expect(reopened.snapshot()).toBe('blocked');
  await reopened.retry();
  expect(fetch).toHaveBeenCalledOnce();
  const restore = vi.fn();
  expect(await reopened.dismiss(restore)).toBe(true);
  expect(restore).toHaveBeenCalledWith('original-session');
});

test('a retry supersedes a prior service refusal before its outcome becomes unknown', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(response(503, 'account_deletion_unavailable'))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(response(503, 'account_deletion_unavailable'))
    .mockResolvedValueOnce(response(200));
  const storage = setup(fetch);
  const deletion = storage.create();

  await deletion.confirm('original-session');
  expect(deletion.snapshot()).toBe('unavailable');
  await deletion.retry();
  expect(deletion.snapshot()).toBe('offline');

  const reopened = storage.create();
  expect(reopened.restore(storage.read())).toBeNull();
  expect(reopened.snapshot()).toBe('resume');
  await reopened.retry();
  expect(reopened.snapshot()).toBe('unknown');
  expect(await reopened.dismiss(vi.fn())).toBe(false);
  await reopened.retry();
  expect(reopened.snapshot()).toBe('complete');
  expect(fetch.mock.calls.every((call) => call[1].headers['Idempotency-Key'] === fetch.mock.calls[0]?.[1].headers['Idempotency-Key'])).toBe(true);
});

test('a deletion refused for too many changes can be left', async () => {
  const storage = setup(vi.fn<FetchLike>().mockResolvedValue(response(429)));
  const deletion = storage.create();
  await deletion.confirm('original-session');
  expect(deletion.snapshot()).toBe('unavailable');
  const restore = vi.fn();
  expect(await deletion.dismiss(restore)).toBe(true);
  expect(restore).toHaveBeenCalledWith('original-session');
});

test('too many changes after a lost answer leaves the result unknown', async () => {
  const fetch = vi.fn<FetchLike>().mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce(response(429));
  const deletion = setup(fetch).create();
  await deletion.confirm('original-session');
  await deletion.retry();
  expect(deletion.snapshot()).toBe('unknown');
});

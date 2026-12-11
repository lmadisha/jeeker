import { afterEach, expect, test, vi } from 'vitest';

import { ExpoPushAdapter } from './push.expo';

afterEach(() => vi.unstubAllGlobals());

test('chunks messages and reports each Expo ticket without returning provider text', async () => {
  const fetchMock = vi.fn<typeof fetch>(async (_url, options) => {
    const batch = JSON.parse(String(options?.body)) as { to: string }[];
    return Response.json({
      data: batch.map(({ to }) =>
        to.endsWith('[0]') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' },
      ),
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  const batch = Array.from({ length: 101 }, (_, index) => ({
    to: `ExpoPushToken[${index}]`, title: 'Test',
  }));
  const results = await new ExpoPushAdapter('synthetic-access').send(batch);
  expect(results).toEqual(['device_not_registered', ...Array(100).fill('accepted')]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0]).toMatchObject([
    'https://exp.host/--/api/v2/push/send',
    { method: 'POST', headers: { Authorization: 'Bearer synthetic-access' }, body: JSON.stringify(batch.slice(0, 100)) },
  ]);
  expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(JSON.stringify(batch.slice(100)));
});

test('an unavailable batch does not hide results from later batches', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('request details'))
    .mockResolvedValueOnce(Response.json({ data: [{ status: 'ok' }] })));
  const results = await new ExpoPushAdapter().send(
    Array.from({ length: 101 }, () => ({ to: 'ExpoPushToken[device]', title: 'Test' })),
  );
  expect(results).toEqual([...Array(100).fill('failed'), 'accepted']);
});

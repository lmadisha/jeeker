import { afterEach, expect, test, vi } from 'vitest';

import type { ChatMessage, OpenJobCard } from '@jeeker/shared';

import { apiUnreachable, browseJobsFeed, createApiOfflineQueue, getBooking, getEarnings, getMe, getOpenJob, getPayoutAccount, listBookings, listCategories, listMessages, listNotifications, getIdDocument, markDone, openChatThread, requestPin, sendMessage, setOfflineSession, type ChatThreadState, type FetchLike } from './index';

const baseUrl = 'https://api.example.test';
const session = { token: 'session-a', scope: 'scope-a' };
let disk: string | null = null;
const storage = {
  read: () => disk,
  write: (value: string) => { disk = value; },
  clear: () => { disk = null; },
};
const result = { currency: 'ZAR', paid_cents: 0, on_its_way_cents: 0, held_cents: 0, bookings: [] };
const response = (value: unknown, status = 200) => ({ ok: status === 200, status, json: async () => value });
const client = (fetch: FetchLike, token = session.token) => ({ baseUrl, getToken: () => token, fetch });
const unreachable: FetchLike = async () => { throw new TypeError('Network down'); };

test('shows the outage when a write is the first request to lose its connection', async () => {
  await getEarnings(client(async () => response(result)));
  expect(apiUnreachable()).toBe(false);
  await expect(requestPin({ baseUrl, fetch: unreachable }, '+27820000000')).rejects.toMatchObject({ code: 'network_error' });
  expect(apiUnreachable()).toBe(true);
  await getEarnings(client(async () => response(result)));
  expect(apiUnreachable()).toBe(false);
});

afterEach(() => {
  setOfflineSession(null, storage);
  vi.restoreAllMocks();
});

test('returns the surname online and leaves it out of the account saved to the device', async () => {
  setOfflineSession(session, storage);
  const me = { id: 'me', first_name: 'Thandi', surname: 'Nkosi', details_complete: true };
  await expect(getMe(client(async () => response(me)))).resolves.toEqual(me);
  expect(disk).toContain('Thandi');
  expect(disk).not.toContain('surname');
  expect(disk).not.toContain('Nkosi');
  setOfflineSession(session, storage);
  await expect(getMe(client(unreachable))).resolves.toEqual({
    id: 'me', first_name: 'Thandi', details_complete: true,
  });
});

test('reads the previous successful list on a network failure, including after reload', async () => {
  setOfflineSession(session, storage);
  await expect(getEarnings(client(async () => response(result)))).resolves.toEqual(result);
  expect(disk).toContain('scope-a');
  expect(disk).not.toContain('session-a');
  setOfflineSession(session, storage);
  await expect(getEarnings(client(unreachable))).resolves.toEqual(result);
  await expect(listBookings(client(unreachable))).rejects.toMatchObject({ code: 'network_error' });
});

test('an Earnings answer saved before it told sent money from money on its way is not shown', async () => {
  setOfflineSession(session, storage);
  await getEarnings(client(async () => response({ ...result, on_its_way_cents: undefined })));
  await expect(getEarnings(client(unreachable))).rejects.toMatchObject({ code: 'network_error' });
});

test('reopening and polling offline use the booking saved by queued mark-done replay', async () => {
  setOfflineSession(session, storage);
  const id = 'booking/id';
  const funded = { id, status: 'funded' };
  const markedDone = { id, status: 'marked_done' };
  await getBooking(client(async () => response({ booking: funded })), id);

  const queued = new Map<string, string>();
  let offline = true;
  const queue = createApiOfflineQueue(client(async () => response({ booking: markedDone })), session.scope, {
    list: () => [...queued.values()],
    write: (_scope, key, value) => { queued.set(key, value); },
    remove: (_scope, key) => { queued.delete(key); },
    clear: () => { queued.clear(); },
  }, () => offline);
  await queue.submit({ kind: 'markDone', target: id, key: 'completion-key' }, vi.fn());
  offline = false;
  await queue.drain();
  expect(queue.getSnapshot().sent).toMatchObject([{ kind: 'markDone', booking: markedDone }]);

  setOfflineSession(session, storage);
  await expect(getBooking(client(unreachable), id)).resolves.toEqual(markedDone);
  await expect(getBooking(client(unreachable), id)).resolves.toEqual(markedDone);

  const completed = { id, status: 'completed' };
  await expect(getBooking(client(async () => response({ booking: completed })), id)).resolves.toEqual(completed);
  await expect(getBooking(client(unreachable), id)).resolves.toEqual(completed);
});

test('a delayed mark-done response cannot overwrite a newer live booking read', async () => {
  setOfflineSession(session, storage);
  const id = 'booking';
  let finishMarkDone!: (value: ReturnType<typeof response>) => void;
  const fetch = vi.fn<FetchLike>(() => new Promise((resolve) => { finishMarkDone = resolve; }));
  const pending = markDone(client(fetch), id, 'completion-key');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

  const completed = { id, status: 'completed' };
  await getBooking(client(async () => response({ booking: completed })), id);
  finishMarkDone(response({ booking: { id, status: 'marked_done' } }));
  await pending;
  await expect(getBooking(client(unreachable), id)).resolves.toEqual(completed);
});

test('isolates accounts and clears stored data and late responses on sign-out', async () => {
  setOfflineSession(session, storage);
  await getEarnings(client(async () => response(result)));
  await expect(getEarnings(client(unreachable, 'session-b'))).rejects.toMatchObject({ code: 'network_error' });
  let complete!: (value: ReturnType<typeof response>) => void;
  const pending = getEarnings(client(() => new Promise((resolve) => { complete = resolve; })));
  await Promise.resolve();
  setOfflineSession(null, storage);
  complete(response(result));
  await pending;
  expect(disk).toBeNull();
  setOfflineSession({ token: 'session-b', scope: 'scope-b' }, storage);
  await expect(getEarnings(client(unreachable, 'session-b'))).rejects.toMatchObject({ code: 'network_error' });
});

test('leaves sensitive and explicitly uncached reads out of device storage', async () => {
  setOfflineSession(session, storage);
  const online = client(async () => response({ idDocument: { rejectionReason: 'private' }, saved: true }));
  await getIdDocument(online);
  await getPayoutAccount(online);
  await listCategories(online);
  expect(disk).toBeNull();
  for (const read of [getIdDocument, getPayoutAccount, listCategories]) {
    await expect(read(client(unreachable))).rejects.toMatchObject({ code: 'network_error' });
  }
});

test('expires old entries and drops a snapshot when the server denies access', async () => {
  setOfflineSession(session, storage);
  await getEarnings(client(async () => response(result)));
  await expect(getEarnings(client(async () => response({}, 403)))).rejects.toMatchObject({ status: 403 });
  await expect(getEarnings(client(unreachable))).rejects.toMatchObject({ code: 'network_error' });
  await getEarnings(client(async () => response(result)));
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 60 * 60 * 1000);
  await expect(getEarnings(client(unreachable))).rejects.toMatchObject({ code: 'network_error' });
  expect(disk).toBeNull();
});

test('does not restore a snapshot from a read that finishes after session revocation', async () => {
  setOfflineSession(session, storage);
  let complete!: (value: ReturnType<typeof response>) => void;
  const pending = getEarnings(client(() => new Promise((resolve) => { complete = resolve; })));
  await expect(listBookings(client(async () => response({}, 401)))).rejects.toMatchObject({ status: 401 });
  complete(response(result));
  await pending;
  expect(disk).toBeNull();
});

test('keeps the newer response when reads finish out of order', async () => {
  setOfflineSession(session, storage);
  let complete!: (value: ReturnType<typeof response>) => void;
  const pending = getEarnings(client(() => new Promise((resolve) => { complete = resolve; })));
  const updated = { ...result, held_cents: 30000 };
  await getEarnings(client(async () => response(updated)));
  complete(response(result));
  await pending;

  await expect(getEarnings(client(unreachable))).resolves.toEqual(updated);
});


test('redacts private booking fields and still requires a live payment check', async () => {
  setOfflineSession(session, storage);
  const booking = {
    id: 'booking',
    status: 'funded',
    job: { title: 'Event setup', address: 'Private booking address' },
    contact: { first_name: 'Demo', phone: 'Private booking phone' },
    proof_photos: [{ id: 'proof', url: 'Private proof link' }],
    dispute: { reason: 'Private dispute reason' },
  };
  await expect(getBooking(client(async () => response({ booking })), 'booking')).resolves.toEqual(booking);
  expect(disk).not.toContain('Private');
  await expect(getBooking(client(unreachable), 'booking')).resolves.toMatchObject({
    job: { title: 'Event setup', address: null }, contact: null, proof_photos: [], dispute: null,
  });
  await expect(getBooking({ ...client(unreachable), liveOnly: true }, 'booking')).rejects.toMatchObject({ code: 'network_error' });
});

test('reopens all previously loaded notification pages, without claiming more are available offline', async () => {
  setOfflineSession(session, storage);
  const first = { notifications: [{ id: 'newer' }], next_cursor: 'next', unread: 2 };
  const older = { notifications: [{ id: 'older' }], next_cursor: 'never-loaded', unread: 2 };
  await listNotifications(client(async () => response(first)));
  await listNotifications(client(async () => response(older)), 'next');
  await expect(listNotifications(client(unreachable))).resolves.toEqual({
    notifications: [{ id: 'newer' }, { id: 'older' }], next_cursor: null, unread: 2,
  });
});

const firstMessage: ChatMessage = {
  id: 'first', sender_id: 'other', body: 'Are you available?', created_at: '2026-12-16T09:00:00Z',
};
const sentMessage: ChatMessage = {
  id: 'sent', sender_id: 'me', body: 'Yes', created_at: '2026-12-16T09:02:00Z',
};
const thread = { messages: [firstMessage], writable: true, other_id: 'other' };

test('reopens a read-only chat after an empty poll updates its metadata', async () => {
  setOfflineSession(session, storage);
  const closed = { ...thread, messages: [], writable: false };
  await listMessages(client(async () => response(thread)), 'application');
  await listMessages(client(async () => response(closed)), 'application', firstMessage.id);

  setOfflineSession(session, storage);
  await expect(listMessages(client(unreachable), 'application')).resolves.toEqual({
    ...closed, messages: [firstMessage],
  });

  await listMessages(client(async () => response(thread)), 'application', firstMessage.id);
  const closedThread = { ...thread, writable: false };
  await listMessages(client(async () => response(closedThread)), 'application');
  setOfflineSession(session, storage);
  await expect(listMessages(client(unreachable), 'application')).resolves.toEqual(closedThread);
});

test('reopens a delivered queued message from disk and polls for the reply that preceded it', async () => {
  setOfflineSession(session, storage);
  const id = 'application/id';
  await listMessages(client(async () => response(thread)), id);

  const queued = new Map<string, string>();
  let offline = true;
  const queue = createApiOfflineQueue(client(async () => response({ message: sentMessage })), session.scope, {
    list: () => [...queued.values()],
    write: (_scope, key, value) => { queued.set(key, value); },
    remove: (_scope, key) => { queued.delete(key); },
    clear: () => { queued.clear(); },
  }, () => offline);
  await queue.submit({ kind: 'sendMessage', target: id, key: 'chat-key', body: sentMessage.body }, vi.fn());
  expect(queued.size).toBe(1);
  offline = false;
  await queue.drain();
  expect(queued.size).toBe(0);

  const reply = { ...firstMessage, id: 'reply', created_at: '2026-12-16T09:01:00Z' };
  await getMe(client(async () => response({ id: 'me' })));
  setOfflineSession(session, storage);
  offline = true;
  const pollUrl = `${baseUrl}/v1/threads/${encodeURIComponent(id)}/messages?after=${firstMessage.id}`;
  const fetch = vi.fn<FetchLike>(async (url, init) => {
    if (offline) return unreachable(url, init);
    return response({ ...thread, messages: url === pollUrl ? [reply, sentMessage] : [] });
  });
  let state: ChatThreadState = {};
  const reopened = openChatThread(client(fetch), id, (next) => { state = next; });
  await reopened.refresh(() => true);
  expect(state.messages).toEqual([firstMessage, sentMessage]);

  offline = false;
  await reopened.refresh(() => true);
  expect(fetch.mock.lastCall?.[0]).toBe(pollUrl);
  expect(state.messages).toEqual([firstMessage, reply, sentMessage]);
  await expect(listMessages(client(unreachable), id)).resolves.toEqual({
    ...thread, messages: [firstMessage, reply, sentMessage],
  });
});

test('keeps a newer live conversation read when a send receipt arrives late', async () => {
  setOfflineSession(session, storage);
  const id = 'application';
  await listMessages(client(async () => response(thread)), id);
  let finishSend!: (value: ReturnType<typeof response>) => void;
  const fetch = vi.fn<FetchLike>(() => new Promise((resolve) => { finishSend = resolve; }));
  const pending = sendMessage(client(fetch), id, sentMessage.body, 'chat-key');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

  const closed = { ...thread, messages: [firstMessage, sentMessage], writable: false };
  await listMessages(client(async () => response(closed)), id);
  finishSend(response({ message: sentMessage }));
  await pending;
  await expect(listMessages(client(unreachable), id)).resolves.toEqual(closed);
});

test('reopens compact Browse results while keeping full job details in their own snapshot', async () => {
  setOfflineSession(session, storage);
  const point = { lat: -26.2041, lng: 28.0473 };
  const filters = { min_price_cents: 20000, q: 'table setup' };
  const card: OpenJobCard = {
    id: 'tables', category_name: 'Events', title: 'Set out tables',
    starts_at: '2026-12-20T12:00:00Z', currency: 'ZAR', price_cents: 25000,
    urgent: false, distance_m: 1200, area: 'Gardens',
  };
  const second = { ...card, id: 'chairs', title: 'Set out chairs' };
  const detail = { ...card, description: 'Set out twenty numbered tables.' };
  const fetch = vi.fn<FetchLike>(async (url) => {
    if (url.includes('/v1/jobs/open/tables?')) return response({ job: detail });
    if (url.includes('cursor=page-2')) {
      return response({ jobs: [card, second], next_cursor: 'page-3' });
    }
    return response({ jobs: [card], next_cursor: 'page-2' });
  });

  const first = await browseJobsFeed(client(fetch), point, filters);
  expect(first).toEqual({ jobs: [card], next_cursor: 'page-2' });
  await expect(browseJobsFeed(client(fetch), point, filters, first)).resolves.toEqual({
    jobs: [card, second], next_cursor: 'page-3',
  });
  const cardRequests = fetch.mock.calls.map(([url]) => url);
  expect(cardRequests).toHaveLength(2);
  for (const url of cardRequests) {
    expect(url).toContain('/v1/jobs/open?');
    expect(url).toMatch(/[?&]view=card(&|$)/);
    expect(url).toMatch(/[?&]q=table%20setup(&|$)/);
    expect(url).toMatch(/[?&]min_price_cents=20000(&|$)/);
  }
  expect(cardRequests[0]).not.toContain('cursor=');
  expect(cardRequests[1]).toMatch(/[?&]cursor=page-2(&|$)/);
  expect(disk).not.toContain(String(point.lat));
  expect(disk).not.toContain(detail.description);
  await expect(getOpenJob(client(fetch), card.id, point)).resolves.toEqual(detail);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[2]?.[0]).not.toContain('view=');

  setOfflineSession(session, storage);
  await expect(browseJobsFeed(client(unreachable), null, {})).resolves.toEqual({
    jobs: [card, second], next_cursor: null,
  });
  await expect(getOpenJob(client(unreachable), card.id, null)).resolves.toEqual(detail);
  await expect(getOpenJob(client(unreachable), second.id, null)).rejects.toMatchObject({ code: 'network_error' });
  await expect(browseJobsFeed({ ...client(unreachable), liveOnly: true }, null, {}))
    .rejects.toMatchObject({ code: 'network_error' });
  await expect(getOpenJob({ ...client(unreachable), liveOnly: true }, card.id, null))
    .rejects.toMatchObject({ code: 'network_error' });
});

test('falls back to the saved read when the connection drops mid-body', async () => {
  setOfflineSession(session, storage);
  await getEarnings(client(async () => response(result)));
  const cut: FetchLike = async () => ({ ok: true, status: 200, json: async () => { throw new TypeError('Body stream aborted'); } });
  await expect(getEarnings(client(cut))).resolves.toEqual(result);
  expect(apiUnreachable()).toBe(true);
  await expect(listBookings(client(cut))).rejects.toMatchObject({ code: 'network_error' });
});

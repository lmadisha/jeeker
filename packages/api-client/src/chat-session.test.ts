import type { ChatMessage } from '@jeeker/shared';
import { expect, test, vi } from 'vitest';

import { createChatThread, watchChat, type ChatThreadState } from './chat-session';

const message: ChatMessage = {
  id: 'stored', sender_id: 'me', body: 'Hello', created_at: '2026-12-11T11:00:00Z',
};

test('renders an optimistic send, retries with the same key, and reconciles a polled copy', async () => {
  let state: ChatThreadState = {};
  const send = vi.fn().mockRejectedValueOnce('network_error').mockResolvedValueOnce(message);
  const list = vi.fn().mockResolvedValueOnce({ messages: [], writable: true })
    .mockResolvedValueOnce({ messages: [message], writable: true })
    .mockResolvedValueOnce({ messages: [], writable: false });
  const thread = createChatThread({
    identify: async () => 'me', list, send, newKey: () => 'retry-key',
    errorCode: String, update: (next) => { state = next; },
  });

  await thread.refresh(() => true);
  expect(thread.send('  Hello  ')).toBe(true);
  expect(state.pending).toEqual({ key: 'retry-key', body: 'Hello', error: undefined });
  expect(thread.send('Duplicate tap')).toBe(false);
  await vi.waitFor(() => expect(state.pending?.error).toBe('network_error'));

  await thread.refresh(() => true);
  thread.retry();
  expect(send.mock.calls).toEqual([['Hello', 'retry-key'], ['Hello', 'retry-key']]);
  await vi.waitFor(() => expect(state.pending).toBeUndefined());
  expect(state.messages).toEqual([message]);

  await thread.refresh(() => true);
  expect(list).toHaveBeenLastCalledWith(message.id);
  expect(state.writable).toBe(false);
  expect(thread.send('Closed')).toBe(false);
});

test('polls without overlapping and stops scheduling after blur', async () => {
  vi.useFakeTimers();
  try {
    let complete: (() => void) | undefined;
    const load = vi.fn((active: () => boolean) => new Promise<void>((resolve) => {
      complete = () => { expect(active()).toBe(false); resolve(); };
    }));
    const stop = watchChat(load, 3);
    await vi.advanceTimersByTimeAsync(6000);
    expect(load).toHaveBeenCalledTimes(1);
    stop();
    complete?.();
    await vi.advanceTimersByTimeAsync(6000);
    expect(load).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test('keeps a replayed message accepted before the first load', async () => {
  let state: ChatThreadState = {};
  const replayed = { ...message, id: 'replayed', created_at: '2026-12-11T12:00:00Z' };
  const thread = createChatThread({
    identify: async () => 'me', list: async () => ({ messages: [message], writable: true }),
    send: vi.fn(), newKey: () => 'key', errorCode: String, update: (next) => { state = next; },
  });
  thread.accept(replayed);
  await thread.refresh(() => true);
  expect(state.messages).toEqual([message, replayed]);
});

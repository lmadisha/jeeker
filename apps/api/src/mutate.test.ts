import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

import { REPLAY_MAX_ENTRIES, REPLAY_TTL_MS } from '@jeeker/shared';
import { expect, test } from 'vitest';

import { createMutationReplay } from './mutate';

function setup(options?: { ttlMs: number }) {
  let now = 0;
  const mutate = createMutationReplay<number>(() => true, { now: () => now, ...options });
  const request = new IncomingMessage(new Socket());
  function run(key: string, work: () => Promise<number>) {
    request.headers['idempotency-key'] = key;
    const response = new ServerResponse(request);
    return mutate(request, response, 'visitor', 'test', () => ({ run: work }), () => {}, { body: null })
      .then(() => response.getHeader('Idempotency-Replayed'));
  }
  function has(key: string) {
    request.headers['idempotency-key'] = key;
    return mutate.has(request, 'visitor', 'test');
  }
  return { run, has, advance: (ms: number) => { now += ms; } };
}

test('expires completed replays from completion and runs the retry again', async () => {
  const { run, has, advance } = setup();
  let calls = 0;
  const work = async () => ++calls;
  await run('key', work);
  advance(REPLAY_TTL_MS - 1);
  expect(await run('key', work)).toBe('true');
  advance(1);
  expect(has('key')).toBe(false);
  expect(await run('key', work)).toBeUndefined();
  expect(calls).toBe(2);
});

test('a store can keep its answers for a shorter time', async () => {
  const { run, advance } = setup({ ttlMs: 1000 });
  let calls = 0;
  const work = async () => ++calls;
  await run('key', work);
  advance(999);
  expect(await run('key', work)).toBe('true');
  advance(1);
  expect(await run('key', work)).toBeUndefined();
  expect(calls).toBe(2);
});

test('only retains the newest completed entries and keeps in-flight work', async () => {
  const { run, has, advance } = setup();
  let finish!: (value: number) => void;
  const pending = new Promise<number>((resolve) => { finish = resolve; });
  const first = run('pending', () => pending);
  advance(REPLAY_TTL_MS);
  const keys = Array.from({ length: REPLAY_MAX_ENTRIES + 2 }, (_, index) => String(index));
  for (const key of keys) await run(key, async () => 1);
  expect(keys.filter(has)).toEqual(keys.slice(3));
  expect(has('pending')).toBe(true);
  const retry = run('pending', async () => { throw new Error('In-flight work was evicted'); });
  finish(1);
  await first;
  expect(await retry).toBe('true');
  expect(has('pending')).toBe(true);
  expect(keys.filter(has)).toEqual(keys.slice(3));
});

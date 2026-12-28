import { randomBytes } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import { createSystemDb } from '../db';
import { memorySignInAttempts, postgresSignInAttempts, type SignInAttempts } from './sign-in-attempts';

const systemDatabaseUrl = process.env.TEST_SYSTEM_DATABASE_URL;
const stores: [string, boolean, () => { store: SignInAttempts; end: () => Promise<void> }][] = [
  ['memory', false, () => ({ store: memorySignInAttempts(), end: async () => {} })],
  ['PostgreSQL', !systemDatabaseUrl, () => {
    const db = createSystemDb(systemDatabaseUrl!);
    return { store: postgresSignInAttempts(db), end: () => db.end() };
  }],
];

for (const [name, skip, open] of stores) {
  describe.skipIf(skip)(`${name} counter`, () => {
    const key = () => randomBytes(32).toString('hex');

    test('counts up in a window that keeps its end, then starts again', async () => {
      const { store, end } = open();
      try {
        const id = key();
        const start = Date.now();
        expect(await store.count(id, start, 1000)).toEqual({ used: 1, endsAt: start + 1000 });
        expect(await store.count(id, start + 500, 1000)).toEqual({ used: 2, endsAt: start + 1000 });
        expect(await store.count(id, start + 999, 1000)).toEqual({ used: 3, endsAt: start + 1000 });
        expect(await store.count(id, start + 1000, 1000)).toEqual({ used: 1, endsAt: start + 2000 });
      } finally {
        await end();
      }
    });

    test('gives twenty counts at the same time 1 to 20, and leaves other keys usable', async () => {
      const { store, end } = open();
      try {
        const id = key();
        const now = Date.now();
        const counts = await Promise.all(Array.from({ length: 20 }, () => store.count(id, now, 60_000)));
        expect(counts.map(({ used }) => used).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
        const other = key();
        await store.use(other, now, async (_, save) => save({ nextSendAt: now + 1000, wrongCount: 7, expiresAt: now + 1000 }));
        expect(await store.use(other, now, async (attempt) => attempt?.wrongCount)).toBe(7);
      } finally {
        await end();
      }
    });
  });
}

import { PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';

import type { SystemDb, Tx } from '../db';
import { CODE_WINDOW_MS } from './verification-code';

// Retain consumed challenges through their original lifetime to preserve the replay response.
const replayRetentionMs = CODE_WINDOW_MS - PIN_RESEND_WAIT_SECONDS * 1000;

export interface SignInAttempt {
  nextSendAt: number;
  wrongCount: number;
  expiresAt: number;
}

type SaveAttempt = (value: SignInAttempt) => void;
type AttemptWork<T> = (
  attempt: SignInAttempt | undefined,
  save: SaveAttempt,
  useRelated: <R>(key: string, work: AttemptWork<R>) => Promise<R>,
) => Promise<T>;

export interface SignInAttempts {
  // A second key shares the send wait and is saved atomically with the destination.
  use<T>(key: string, now: number, work: AttemptWork<T>, throttleKey?: string): Promise<T>;
  /** Counts one more in the running window, or starts a new one at `now`. `used` includes this one. */
  count(key: string, now: number, windowMs: number): Promise<{ used: number; endsAt: number }>;
}

export function postgresSignInAttempts(db: SystemDb): SignInAttempts {
  async function useRows<T>(tx: Tx, key: string, instant: Date, work: AttemptWork<T>, throttleKey?: string) {
    const keys = throttleKey ? [key, throttleKey].sort() : [key];
    for (const lockKey of keys) {
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [lockKey]);
    }
    const { rows: [row] } = await tx.query<{ next_send_at: Date; wrong_count: number; expires_at: Date }>(
      'select next_send_at, wrong_count, expires_at from public.sign_in_attempts where key = any($1::text[]) and (expires_at > $2 or next_send_at > $3) order by next_send_at desc limit 1 for update',
      [keys, instant, new Date(+instant - replayRetentionMs)],
    );
    let changed: SignInAttempt | undefined;
    const result = await work(row && {
      nextSendAt: +row.next_send_at, wrongCount: row.wrong_count, expiresAt: +row.expires_at,
    }, (value) => { changed = value; }, (relatedKey, relatedWork) =>
      useRows(tx, relatedKey, instant, relatedWork));
    if (changed) {
      await tx.query(`insert into public.sign_in_attempts (key, next_send_at, wrong_count, expires_at)
        select unnest($1::text[]), $2, $3, $4
        on conflict (key) do update set next_send_at = excluded.next_send_at,
          wrong_count = excluded.wrong_count, expires_at = excluded.expires_at`,
      [keys, new Date(changed.nextSendAt), changed.wrongCount, new Date(changed.expiresAt)]);
    }
    return result;
  }

  return {
    use: (key, now, work, throttleKey) => db.transaction(async (tx) => {
      const instant = new Date(now);
      const result = await useRows(tx, key, instant, work, throttleKey);
      await tx.query(`delete from public.sign_in_attempts where key in (
        select key from public.sign_in_attempts where expires_at <= $1 and next_send_at <= $2 limit 100 for update skip locked
      )`, [instant, new Date(now - replayRetentionMs)]);
      return result;
    }),
    // use() removes the old rows.
    count: (key, now, windowMs) => db.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ wrong_count: number; expires_at: Date }>(
        `insert into public.sign_in_attempts as a (key, next_send_at, wrong_count, expires_at) values ($1, $2, 1, $3)
        on conflict (key) do update set
          wrong_count = case when a.expires_at > excluded.next_send_at then a.wrong_count + 1 else 1 end,
          expires_at = case when a.expires_at > excluded.next_send_at then a.expires_at else excluded.expires_at end,
          next_send_at = excluded.next_send_at
        returning wrong_count, expires_at`,
        [key, new Date(now), new Date(now + windowMs)],
      );
      return { used: row!.wrong_count, endsAt: +row!.expires_at };
    }),
  };
}

/** Isolated fake for tests and local development with no database. */
export function memorySignInAttempts(): SignInAttempts {
  const rows = new Map<string, SignInAttempt>();
  const pending = new Map<string, Promise<unknown>>();
  const store: SignInAttempts = {
    async use(key, now, work, throttleKey) {
      const keys = throttleKey ? [key, throttleKey] : [key];
      const next = Promise.allSettled(keys.map((id) => pending.get(id))).then(async () => {
        for (const [id, attempt] of rows) {
          if (attempt.expiresAt <= now && attempt.nextSendAt <= now - replayRetentionMs) rows.delete(id);
        }
        const latest = keys.map((id) => rows.get(id)).sort((a, b) =>
          (b?.nextSendAt ?? 0) - (a?.nextSendAt ?? 0))[0];
        return work(latest, (value) => {
          for (const id of keys) rows.set(id, value);
        }, (relatedKey, relatedWork) => store.use(relatedKey, now, relatedWork));
      });
      for (const id of keys) pending.set(id, next);
      try {
        return await next;
      } finally {
        for (const id of keys) if (pending.get(id) === next) pending.delete(id);
      }
    },
    async count(key, now, windowMs) {
      const row = rows.get(key);
      const running = row && row.expiresAt > now;
      const next = { nextSendAt: now, wrongCount: running ? row.wrongCount + 1 : 1, expiresAt: running ? row.expiresAt : now + windowMs };
      rows.set(key, next);
      return { used: next.wrongCount, endsAt: next.expiresAt };
    },
  };
  return store;
}

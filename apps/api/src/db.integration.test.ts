import { randomBytes, randomUUID } from 'node:crypto';

import { Client, type PoolClient, type QueryResult } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import { createDb, createSystemDb, type SystemDb, type Tx } from './db';

// Needs a migrated database and the real logins: the accounts are committed, and taken away at the end.
const url = process.env.TEST_APP_DATABASE_URL;
const adminUrl = process.env.TEST_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !adminUrl || !systemUrl)("the API's two database handles", () => {
  const admin = new Client({ connectionString: adminUrl });
  const system = createSystemDb(systemUrl!);
  const db = createDb(url!, system);
  const worker = randomUUID();
  const superAdmin = randomUUID();

  const actor = 'select actor_id from public.current_api_actor()';
  const backend = async (tx: Tx) =>
    (await tx.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid;

  /** A system pool that gives its own rows for the first `times` transactions, then the real ones. */
  function fakeSystem(rows: () => Promise<{ key: Buffer }[]>, times = Infinity) {
    let reads = 0;
    const fake: SystemDb = {
      transaction: (fn) => ++reads > times
        ? system.transaction(fn)
        : fn({ query: async () => ({ rows: await rows() }) as unknown as QueryResult } as unknown as Tx),
    };
    return { fake, reads: () => reads };
  }

  async function withDb(systemDb: SystemDb, work: (db: ReturnType<typeof createDb>) => Promise<void>) {
    const other = createDb(url!, systemDb);
    try {
      await work(other);
    } finally {
      await other.end();
    }
  }

  beforeAll(async () => {
    await admin.connect();
    await admin.query(
      `insert into users (id, phone, is_worker, admin_level)
       values ($1, $2, true, null), ($3, $4, false, 'super_admin')`,
      [worker, `test:${worker}`, superAdmin, `test:${superAdmin}`],
    );
    await admin.query('insert into user_settings (user_id) values ($1), ($2)', [worker, superAdmin]);
  });

  afterAll(async () => {
    await db.end();
    await system.end();
    await admin.query('delete from user_settings where user_id in ($1, $2)', [worker, superAdmin]);
    await admin.query('delete from users where id in ($1, $2)', [worker, superAdmin]);
    await admin.end();
  });

  test('a request is its user, the next one on the connection is the next user, and a visitor is nobody', async () => {
    const as = (id: string) => db.asUser(id, async (tx) => ({
      pid: await backend(tx),
      actors: (await tx.query(actor)).rows,
    }));
    const left = async () => (await db.asVisitor((tx) => tx.query(
      `select pg_backend_pid() as pid, (${actor}) as actor,
              current_setting('app.user_id', true) as id, current_setting('app.user_proof', true) as proof`,
    ))).rows;
    const first = await as(worker);
    const nobody = [{ pid: first.pid, actor: null, id: '', proof: '' }];
    expect(await left()).toEqual(nobody);
    const second = await as(superAdmin);
    expect(first.actors).toEqual([{ actor_id: worker }]);
    expect(second).toEqual({ pid: first.pid, actors: [{ actor_id: superAdmin }] });
    // Nothing of the user stays on the connection, also not after a request that failed.
    await expect(db.asUser(superAdmin, (tx) => tx.query('select 1 / 0'))).rejects.toMatchObject({ code: '22012' });
    expect(await left()).toEqual(nobody);
  });

  test('a request that names a super admin in app.user_id acts as nobody', async () => {
    const forged = <T>(fn: (tx: Tx) => Promise<T>) => db.asUser(worker, async (tx) => {
      await tx.query("select set_config('app.user_id', $1, true)", [superAdmin]);
      return fn(tx);
    });
    for (const read of [actor, 'select id from users', 'select user_id from user_settings']) {
      expect((await forged((tx) => tx.query(read))).rows).toEqual([]);
    }
    await expect(forged((tx) => tx.query('select public.set_user_suspended($1, true, $2)', [worker, 'forged'])))
      .rejects.toMatchObject({ code: '42501' });
    await expect(forged((tx) => tx.query("select public.set_admin_level($1, 'super_admin')", [worker])))
      .rejects.toMatchObject({ code: '42501' });
  });

  test('a proof is worth nothing in the next transaction', async () => {
    const stolen = await db.asUser(superAdmin, async (tx) => ({
      pid: await backend(tx),
      settings: (await tx.query<{ id: string; proof: string }>(
        "select current_setting('app.user_id') as id, current_setting('app.user_proof') as proof",
      )).rows[0]!,
    }));
    await db.asUser(worker, async (tx) => {
      expect(await backend(tx)).toBe(stolen.pid);
      await tx.query("select set_config('app.user_id', $1, true), set_config('app.user_proof', $2, true)", [
        stolen.settings.id, stolen.settings.proof,
      ]);
      expect((await tx.query(actor)).rows).toEqual([]);
    });
  });

  test('a request cannot read the key', async () => {
    await expect(db.asUser(worker, (tx) => tx.query('select key from public.api_actor_key')))
      .rejects.toMatchObject({ code: '42501' });
  });

  test('after a wrong key the requests that use it fail, not as erased accounts, and the next ones read it once', async () => {
    const { fake, reads } = fakeSystem(async () => [{ key: randomBytes(32) }], 1);
    await withDb(fake, async (other) => {
      const work = vi.fn(async (tx: Tx) => (await tx.query(actor)).rows);
      const five = () => Promise.allSettled(Array.from({ length: 5 }, () => other.asUser(worker, work)));
      for (const result of await five()) {
        expect(result).toMatchObject({ status: 'rejected', reason: { name: 'DbError', code: 'JK007' } });
        expect(result).not.toHaveProperty('reason.constraint', 'erased_account');
      }
      expect(work).not.toHaveBeenCalled();
      expect(await five()).toEqual(Array(5).fill({ status: 'fulfilled', value: [{ actor_id: worker }] }));
      expect(reads()).toBe(2);
    });
  });

  test('requests at the same time read the key once, and a failed read is tried again', async () => {
    let reads = 0;
    let broken = true;
    const counting: SystemDb = {
      transaction: async (fn) => {
        reads += 1;
        if (broken) throw new Error('no database');
        return system.transaction(fn);
      },
    };
    await withDb(counting, async (other) => {
      const five = () => Promise.allSettled(Array.from({ length: 5 }, () => other.asUser(worker, async () => 'ran')));
      expect((await five()).map((result) => result.status)).toEqual(Array(5).fill('rejected'));
      expect(reads).toBe(1);
      broken = false;
      expect((await five()).map((result) => result.status)).toEqual(Array(5).fill('fulfilled'));
      expect(reads).toBe(2);
    });
  });

  test('without a key a signed-in request fails before its own work', async () => {
    await withDb(fakeSystem(async () => []).fake, async (other) => {
      const work = vi.fn(async () => 'ran');
      await expect(other.asUser(worker, work)).rejects.toThrow('actor key');
      expect(work).not.toHaveBeenCalled();
    });
  });

  describe.each<[string, SystemDb['transaction']]>([
    ['request pool', (fn) => db.asUser(worker, fn)],
    ['jeeker_system pool', (fn) => system.transaction(fn)],
  ])('PostgreSQL closes a connection of the %s', (_pool, transaction) => {
    afterEach(() => { vi.restoreAllMocks(); });

    test.each([
      ['while a query runs', 'PgSleep'],
      ['right before the commit', 'ClientRead'],
    ])('%s: only that request fails', async (_moment, event) => {
      const logs = (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level));
      let lost = 0;
      let ended: Promise<unknown> | undefined;
      const work = vi.fn(async (tx: Tx) => {
        lost = await backend(tx);
        ended = new Promise((resolve) => { (tx as PoolClient).once('end', resolve); });
        const closed = vi.waitFor(async () => {
          const { rows } = await admin.query(
            'select pg_terminate_backend(pid) from pg_stat_activity where pid = $1 and wait_event = $2', [lost, event],
          );
          expect(rows).toHaveLength(1);
        });
        await Promise.all([closed, event === 'PgSleep' ? tx.query('select pg_sleep(60)') : ended]);
      });
      await expect(transaction(work)).rejects.toThrow();
      // An 'error' event that nobody listens to ends the API. Vitest survives it, but then pg never gets to 'end'.
      await ended;
      expect(work).toHaveBeenCalledOnce();
      expect(await transaction(backend)).not.toBe(lost);
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    });
  });
});

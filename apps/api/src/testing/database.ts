import { Client } from 'pg';

import { openAccount, readActorKey, sanitize, setUser, TRANSACTION_ID, type Db, type SystemDb, type Tx } from '../db';

/** Tests that need a migrated and seeded database are skipped without it. */
export const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);

/**
 * The API's two database handles on one owner connection. The test connects, begins, and rolls back or ends,
 * so no row is left behind. Each call runs with the role of the real pool and in a savepoint, so an error
 * undoes only that call. Between calls the connection is the owner, for fixtures that no request may write.
 */
export function testDatabase() {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });

  let key: Buffer | undefined;

  /** One outer transaction holds many calls, so each call sets the actor, or takes it away. */
  async function signIn(userId: string) {
    if (!userId) {
      await client.query("select set_config('app.user_id', '', true), set_config('app.user_proof', '', true)");
      return;
    }
    key ??= await readActorKey(client);
    const { rows: [transaction] } = await client.query<{ id: string }>(TRANSACTION_ID);
    await setUser(client, userId, transaction!.id, key);
  }

  async function run<T>(role: 'jeeker_app' | 'jeeker_system', userId: string, fn: (tx: Tx) => Promise<T>) {
    await client.query('savepoint request');
    try {
      // Before the role changes: only the owner and jeeker_system can read the key.
      await signIn(userId);
      await client.query(`set local role ${role}`);
      if (userId) await openAccount(client, userId);
      const result = await fn(client);
      await client.query('reset role');
      await client.query('release savepoint request');
      return result;
    } catch (error) {
      // Also puts back the role and the actor from before the call.
      await client.query('rollback to savepoint request');
      await client.query('release savepoint request');
      throw sanitize(error);
    }
  }

  const db: Db = {
    asUser: (userId, fn) => run('jeeker_app', userId, fn),
    asVisitor: (fn) => run('jeeker_app', '', fn),
  };
  const systemDb: SystemDb = { transaction: (fn) => run('jeeker_system', '', fn) };
  return { client, db, systemDb };
}

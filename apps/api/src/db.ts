import { createHmac } from 'node:crypto';

import { DatabaseError, Pool, type PoolClient, type QueryResult } from 'pg';

/** Runs queries in one transaction under one request context. Never log query parameters: they hold phones and dates of birth. */
export type Tx = Pick<PoolClient, 'query'>;

export interface Db {
  /** A signed-in user's request: policies see app.user_id. */
  asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /**
   * One statement before anyone is signed in, without a transaction and without an actor: policies show it
   * no rows, so only a function such as account_for_session() answers.
   */
  asVisitor<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export interface SystemDb {
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

/**
 * A pg error's message, detail and parameters can hold a phone, a name or a date of birth
 * (unique and check violations quote the row). Only the code and constraint name leave this file.
 */
export class DbError extends Error {
  constructor(
    readonly code: string,
    readonly constraint?: string,
  ) {
    super(`Database error ${code}${constraint ? ` (${constraint})` : ''}`);
    this.name = 'DbError';
  }
}

export function sanitize(error: unknown): unknown {
  return error instanceof DatabaseError
    ? new DbError(error.code ?? 'unknown', error.constraint)
    : error;
}

/** Names this transaction on this connection. A proof holds only inside it. */
export const TRANSACTION_ID = "select pg_backend_pid() || '|' || extract(epoch from now()) as id";

/** The key that proofs are made with. Only jeeker_system can read it. Keep it out of settings, errors and logs. */
export async function readActorKey(tx: Tx): Promise<Buffer> {
  const { rows: [row] } = await tx.query<{ key: Buffer }>('select key from public.api_actor_key');
  if (!row) throw new Error('The actor key is missing.');
  return row.key;
}

/** current_api_actor() accepts the account only with this proof. */
export async function setUser(tx: Tx, userId: string, transactionId: string, key: Buffer): Promise<void> {
  const proof = createHmac('sha256', key).update(`${userId}|${transactionId}`).digest('hex');
  // is_local = true: the settings vanish at commit or rollback, so a pooled connection never keeps a user.
  await tx.query("select set_config('app.user_id', $1, true), set_config('app.user_proof', $2, true)", [userId, proof]);
}

/** False from the database is an erased account. A refused proof is an error, JK007. */
export async function openAccount(tx: Tx, userId: string): Promise<void> {
  const { rows: [account] } = await tx.query<{ ready: boolean }>('select public.account_data_open($1) as ready', [userId]);
  if (!account?.ready) throw new DbError('42501', 'erased_account');
}

function createTransactionPool(connectionString: string) {
  const pool = new Pool({ connectionString });
  // An idle client dropping must not crash the process or log connection details.
  pool.on('error', () => console.error('Database pool error'));
  // Nor must a client in use, which the pool does not listen to. Its request still fails, at the latest at the commit,
  // and the pool drops the client on release. Not `once`: a lost client can emit 'error' twice.
  pool.on('connect', (client) => client.on('error', () => {}));

  async function run<T>(fn: (tx: Tx, transactionId: string) => Promise<T>) {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      // One message, so no extra round trip. pg then answers with one result for each; its types say one.
      const results = await client.query(`begin; ${TRANSACTION_ID}`) as unknown as [unknown, QueryResult<{ id: string }>];
      const result = await fn(client, results[1].rows[0]!.id);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch((rollbackError: Error) => {
        broken = rollbackError;
      });
      throw sanitize(error);
    } finally {
      // Releasing with an error destroys the connection instead of returning it to the pool.
      client.release(broken);
    }
  }

  return { pool, run, end: () => pool.end() };
}

/**
 * `connectionString` is DATABASE_URL, the jeeker_app role. Settings are transaction-local, so a transaction pooler works.
 * `systemDb` reads the key that signs the account of each request.
 */
export function createDb(connectionString: string, systemDb: SystemDb): Db & { end(): Promise<void> } {
  const { pool, run, end } = createTransactionPool(connectionString);
  let actorKey: Promise<Buffer> | undefined;
  return {
    asUser: async (userId, fn) => {
      // Read before a connection is taken, so no request holds one while it waits for the other.
      const read = actorKey ??= systemDb.transaction(readActorKey).catch((error: unknown) => {
        actorKey = undefined;
        throw error;
      });
      const key = await read;
      return run(async (tx, transactionId) => {
        await setUser(tx, userId, transactionId, key);
        await openAccount(tx, userId);
        return fn(tx);
      }).catch((error: unknown) => {
        // JK007: the proof was refused, so the key has changed. The next request reads it again.
        if (error instanceof DbError && error.code === 'JK007' && actorKey === read) actorKey = undefined;
        throw error;
      });
    },
    asVisitor: (fn) => fn(pool).catch((error) => { throw sanitize(error); }),
    end,
  };
}

/**
 * `connectionString` is SYSTEM_DATABASE_URL, the jeeker_system role.
 * Money, scheduled jobs, sign-in, sessions, account erasure and sending to devices use this pool.
 * Keep user request data in the actor-scoped pool.
 */
export function createSystemDb(connectionString: string): SystemDb & { end(): Promise<void> } {
  const { run, end } = createTransactionPool(connectionString);
  return { transaction: (fn) => run((tx) => fn(tx)), end };
}

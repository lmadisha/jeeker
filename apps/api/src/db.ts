import { DatabaseError, Pool, type PoolClient } from 'pg';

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

function createTransactionPool(connectionString: string) {
  const pool = new Pool({ connectionString });
  // An idle client dropping must not crash the process or log connection details.
  pool.on('error', () => console.error('Database pool error'));

  async function run<T>(userId: string, fn: (tx: Tx) => Promise<T>) {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('begin');
      // is_local = true: the settings vanish at commit or rollback, so a pooled connection never keeps a user.
      await client.query("select set_config('app.user_id', $1, true)", [userId]);
      const result = await fn(client);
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

/** `connectionString` is DATABASE_URL, the jeeker_app role. Settings are transaction-local, so a transaction pooler works. */
export function createDb(connectionString: string): Db & { end(): Promise<void> } {
  const { pool, run, end } = createTransactionPool(connectionString);
  return {
    asUser: (userId, fn) => run(userId, async (tx) => {
      const { rows: [account] } = await tx.query<{ ready: boolean }>('select public.account_data_open($1) as ready', [userId]);
      if (!account?.ready) throw new DbError('42501', 'erased_account');
      return fn(tx);
    }),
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
  return { transaction: (fn) => run('', fn), end };
}

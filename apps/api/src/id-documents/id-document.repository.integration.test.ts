import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test, vi } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { sanitize, type Db } from '../db';
import { PostgresIdDocumentRepository } from './id-document.repository.postgres';

const url = process.env.TEST_APP_DATABASE_URL;

test.skipIf(!url)('Postgres submission rolls back storage failure and enforces one pending document per owner', async () => {
  const client = new Client({ connectionString: url });
  async function scoped<T>(userId: string, system: string, run: (tx: Client) => Promise<T>) {
    await client.query('savepoint test_scope');
    try {
      await client.query("select set_config('app.user_id', $1, true), set_config('app.system', $2, true)", [userId, system]);
      const result = await run(client);
      await client.query('release savepoint test_scope');
      return result;
    } catch (error) {
      await client.query('rollback to savepoint test_scope');
      await client.query('release savepoint test_scope');
      throw sanitize(error);
    }
  }
  const db: Db = {
    asUser: (id, run) => scoped(id, 'off', run),
    asSystem: (run) => scoped('', 'on', run),
  };
  await client.connect();
  try {
    await client.query('begin');
    const users = new PostgresUserRepository(db);
    const docs = new PostgresIdDocumentRepository(db);
    const { id } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    const { id: other } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    const path = `id-documents/${id}/${randomUUID()}`;
    const store = vi.fn().mockRejectedValueOnce(new Error('storage failed')).mockResolvedValue(undefined);
    await expect(docs.submit(id, path, store)).rejects.toThrow('storage failed');
    expect(await docs.latest(id)).toBeNull();
    const document = await docs.submit(id, path, store);
    expect(document).toEqual({ status: 'pending', submittedAt: expect.any(String), rejectionReason: null });
    expect(await docs.latest(id)).toEqual(document);
    expect(await docs.latest(other)).toBeNull();
    expect(await docs.submit(id, `${path}-another`, store)).toBe('id_document_pending');
    expect(store).toHaveBeenCalledTimes(2);
  } finally {
    await client.end();
  }
});

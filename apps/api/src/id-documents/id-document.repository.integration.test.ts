import { randomUUID } from 'node:crypto';

import { expect, test, vi } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresIdDocumentRepository } from './id-document.repository.postgres';

test.skipIf(!hasTestDatabase)('Postgres submission rolls back storage failure and enforces one pending document per owner', async () => {
  const { client, db, systemDb } = testDatabase();
  await client.connect();
  try {
    await client.query('begin');
    const users = new PostgresUserRepository(db, systemDb);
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

import { randomUUID } from 'node:crypto';

import { expect, test, vi } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { PostgresOfferingRepository } from '../offerings/offering.repository.postgres';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresCertificateRepository } from './certificate.repository.postgres';

test.skipIf(!hasTestDatabase)('Postgres scopes requirements and status to the worker and rolls back a failed upload', async () => {
  const { client, db, systemDb } = testDatabase();
  await client.connect();
  try {
    await client.query('begin');
    const users = new PostgresUserRepository(db, systemDb);
    const offerings = new PostgresOfferingRepository(db);
    const certificates = new PostgresCertificateRepository(db);
    const { id } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    await users.updateTypes(id, ['worker']);
    const fixture = await db.asUser(id, (tx) => tx.query<{ id: string; category_id: string }>(
      'select id, category_id from public.category_requirements where id = $1',
      ['50000000-0000-4000-8000-000000000070'],
    ));
    const requirement = fixture.rows[0]!;
    const path = `certificates/${id}/${randomUUID()}`;
    const store = vi.fn().mockRejectedValueOnce(new Error('storage failed')).mockResolvedValue(undefined);

    expect(await certificates.list(id)).toEqual([]);
    expect(await certificates.submit(id, requirement.id, path, store)).toBe('not_found');
    await offerings.save(id, requirement.category_id, {
      rate_cents: null, currency: 'ZAR', base_location: { lat: -33.92, lng: 18.42 },
      max_distance_km: 25, availability: { days: [] },
    });
    await expect(certificates.submit(id, requirement.id, path, store)).rejects.toThrow('storage failed');
    expect(await certificates.list(id)).toMatchObject([{ id: requirement.id, certificate: null }]);
    const pending = await certificates.submit(id, requirement.id, path, store);
    expect(pending).toEqual({ status: 'pending', submittedAt: expect.any(String), rejectionReason: null });
    expect(await certificates.list(id)).toMatchObject([{ id: requirement.id, certificate: pending }]);
    expect(await certificates.submit(id, requirement.id, path, store)).toBe('certificate_pending');

    const { id: other } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    await users.updateTypes(other, ['worker']);
    expect(await certificates.list(other)).toEqual([]);
    expect(store).toHaveBeenCalledTimes(2);
  } finally {
    await client.end();
  }
});

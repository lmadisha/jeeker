import { randomUUID } from 'node:crypto';

import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { createDb, createSystemDb } from '../db';
import { PostgresDeviceRepository } from './device.repository.postgres';

const url = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

test.skipIf(!url || !systemUrl)('concurrent registrations keep one owner and a former owner cannot delete it', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const users = new PostgresUserRepository(db, systemDb);
  const devices = new PostgresDeviceRepository(db, systemDb);
  const device = { token: `ExpoPushToken[${randomUUID()}]`, platform: 'android' as const };
  try {
    // Surface an unapplied migration before creating any fixture accounts.
    await devices.list(randomUUID());
    const a = (await users.findOrCreateByPhone(`test:${randomUUID()}`)).id;
    const b = (await users.findOrCreateByPhone(`test:${randomUUID()}`)).id;
    try {
      await Promise.all([devices.register(a, device), devices.register(b, device)]);
      expect([...(await devices.list(a)), ...(await devices.list(b))]).toEqual([device.token]);
      await devices.register(b, device);
      await devices.remove(a, device.token);
      expect(await devices.list(a)).toEqual([]);
      expect(await devices.list(b)).toEqual([device.token]);
      await devices.prune(b, [device.token]);
      expect(await devices.list(b)).toEqual([]);
    } finally {
      await systemDb.transaction((tx) => tx.query('delete from public.device_tokens where token = $1', [device.token]));
    }
  } finally {
    await db.end();
    await systemDb.end();
  }
});

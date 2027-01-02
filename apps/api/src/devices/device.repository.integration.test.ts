import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { createDb, createSystemDb } from '../db';
import { PostgresDeviceRepository } from './device.repository.postgres';

const url = process.env.TEST_APP_DATABASE_URL;
const adminUrl = process.env.TEST_DATABASE_URL;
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
      await Promise.all([devices.register(a, device, null), devices.register(b, device, null)]);
      expect([...(await devices.list(a)), ...(await devices.list(b))]).toEqual([device.token]);
      await devices.register(b, device, null);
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

test.skipIf(!url || !adminUrl || !systemUrl)('a phone gets notices only while the session that registered it lasts', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const admin = new Client({ connectionString: adminUrl });
  const users = new PostgresUserRepository(db, systemDb);
  const devices = new PostgresDeviceRepository(db, systemDb);
  const hex = () => randomUUID().replaceAll('-', '').repeat(2);
  const phone = () => ({ token: `ExpoPushToken[${randomUUID()}]`, platform: 'android' as const });
  const ids: string[] = [];
  await admin.connect();
  try {
    const { id } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    ids.push(id);
    const [code, here, elsewhere] = [hex(), hex(), hex()] as const;
    const subject = randomUUID();
    const answered = Date.now();
    expect(await users.createSession(id, code)).toBe(true);
    expect(await users.addSocial(code, 'google', subject, answered)).toBe(true);
    // One millisecond ahead: the addition can be in the same millisecond.
    for (const session of [here, elsewhere]) {
      expect(await users.createSocialSession(id, session, 'google', subject, Date.now() + 1)).toBe(true);
    }
    const [first, second, third, late] = [phone(), phone(), phone(), phone()];
    await devices.register(id, first, code);
    await devices.register(id, second, here);
    await devices.register(id, third, elsewhere);
    expect((await devices.list(id)).sort()).toEqual([first.token, second.token, third.token].sort());

    await users.removeSocial(id, here, 'google');
    expect((await devices.list(id)).sort()).toEqual([first.token, second.token].sort());
    await devices.register(id, late, elsewhere);
    expect((await devices.list(id)).sort()).toEqual([first.token, second.token].sort());

    // Somebody signs in again on that phone: the new session counts, not the one that ended.
    await devices.register(id, third, here);
    expect((await devices.list(id)).sort()).toEqual([first.token, second.token, third.token].sort());
  } finally {
    await db.end();
    await systemDb.end();
    await admin.query('delete from public.auth_identities where user_id = any($1)', [ids]);
    await admin.query('delete from public.users where id = any($1)', [ids]);
    await admin.end();
  }
});

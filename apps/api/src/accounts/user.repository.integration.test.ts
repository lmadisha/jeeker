import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { createDb, createSystemDb, sanitize, type Db } from '../db';
import { PostgresUserRepository } from './user.repository.postgres';

// Needs a migrated database and the jeeker_app login. Skipped when the variable is not set.
const url = process.env.TEST_APP_DATABASE_URL;
const adminUrl = process.env.TEST_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

test.skipIf(!url || !adminUrl || !systemUrl)('private account contact data is scoped to the owner and the money system', async () => {
  const db = createDb(url!);
  const systemDb = createSystemDb(systemUrl!);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db);
  const ownerId = randomUUID();
  const otherId = randomUUID();
  const address = `${ownerId}@example.net`;

  await admin.connect();
  try {
    await admin.query('insert into users (id, phone) values ($1, $2), ($3, $4)', [
      ownerId, `test:${ownerId}`, otherId, `test:${otherId}`,
    ]);
    const send = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    expect(await repo.saveEmail(ownerId, address, send)).toBe(true);
    expect(await repo.saveEmail(otherId, address, send)).toBe(true);
    expect(await repo.confirmEmail(ownerId, address)).toBe('verified');
    expect(await repo.readEmail(ownerId)).toMatchObject({ email: address, emailVerified: true });
    expect(await repo.confirmEmail(otherId, address)).toBe('taken');
    expect(send).toHaveBeenCalledTimes(2);
    expect(await repo.readEmail(otherId)).toMatchObject({ email: address, emailVerified: false });

    await expect(db.asUser(otherId, (tx) => tx.query('select email from users where id = $1', [ownerId])))
      .rejects.toMatchObject({ code: '42501' });
    const system = await systemDb.transaction((tx) => tx.query('select email from users where id = $1', [ownerId]));
    expect(system.rows).toEqual([{ email: address }]);
    const otherAddress = `${otherId}@example.net`;
    await expect(repo.saveEmail(ownerId, otherAddress, async () => {
      throw new Error('Provider unavailable');
    })).rejects.toThrow('Provider unavailable');
    expect(await repo.readEmail(ownerId)).toMatchObject({ email: address, emailVerified: true });
  } finally {
    await db.end();
    await systemDb.end();
    await admin.query('delete from users where id in ($1, $2)', [ownerId, otherId]);
    await admin.end();
  }
});

test.skipIf(!url || !adminUrl)('erasure waits for an in-flight profile upload and refuses later writes', async () => {
  const db = createDb(url!);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db);
  const { id } = await repo.findOrCreateByPhone(`test:${randomUUID()}`);
  const digest = randomUUID().replaceAll('-', '').repeat(2);
  const request = randomUUID().replaceAll('-', '').repeat(2);
  const path = `profile-photos/${id}/fixture.jpg`;
  let entered!: () => void;
  let release!: () => void;
  const uploading = new Promise<void>((resolve) => { entered = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });

  try {
    await admin.connect();
    await admin.query('update users set email = $2, email_verified_at = now(), pending_email = $3 where id = $1', [
      id, `${id}@example.net`, `pending-${id}@example.net`,
    ]);
    expect(await repo.createSession(id, digest)).toBe(true);
    const upload = repo.updatePhotoPath(id, path, async () => {
      entered();
      await held;
    });
    await uploading;
    const erasure = repo.beginErasure(digest, request, true);
    try {
      await vi.waitFor(async () => {
        const { rows: [result] } = await admin.query<{ waiting: boolean }>(
          `select exists (select 1 from pg_locks where locktype = 'advisory' and not granted
             and classid::bigint = ((hashtextextended($1, 160) >> 32) & 4294967295)
             and objid::bigint = (hashtextextended($1, 160) & 4294967295)) as waiting`,
          [id],
        );
        expect(result?.waiting).toBe(true);
      });
    } finally {
      release();
    }
    expect(await upload).toBe(true);
    expect(await erasure).toMatchObject({ state: 'pending', task: { id, paths: [path] } });
    const staleUpload = vi.fn<() => Promise<void>>();
    expect(await repo.updatePhotoPath(id, path, staleUpload)).toBe(false);
    expect(staleUpload).not.toHaveBeenCalled();
    expect(await repo.updateDetails(id, { firstName: 'Late', surname: 'Write', dateOfBirth: '1990-01-01' })).toBeNull();
    expect(await repo.findBySession(digest)).toBeNull();
    const erased = await admin.query('select phone, email, pending_email, email_verified_at from users where id = $1', [id]);
    expect(erased.rows).toEqual([{ phone: `erased:${id}`, email: null, pending_email: null, email_verified_at: null }]);
  } finally {
    release();
    await db.end();
    await admin.query('delete from public.users where id = $1', [id]);
    await admin.end();
  }
});

describe.skipIf(!url)('PostgresUserRepository (jeeker_app, row-level security on)', () => {
  const client = new Client({ connectionString: url });
  // Everything runs in one outer transaction that is rolled back, so no row is left behind.
  // Each helper call is a savepoint with the same settings as the real db.ts.
  const db: Db = {
    asUser: (userId, fn) => scoped(userId, 'off', fn),
    asSystem: (fn) => scoped('', 'on', fn),
  };
  async function scoped<T>(userId: string, system: 'on' | 'off', fn: (tx: Client) => Promise<T>) {
    await client.query('savepoint t');
    try {
      await client.query("select set_config('app.user_id', $1, true), set_config('app.system', $2, true)", [userId, system]);
      const result = await fn(client);
      await client.query('release savepoint t');
      return result;
    } catch (error) {
      await client.query('rollback to savepoint t');
      throw sanitize(error);
    }
  }
  const repo = new PostgresUserRepository(db);
  const phone = () => `+2782${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

  beforeAll(() => client.connect());
  afterAll(() => client.end());
  beforeEach(() => client.query('begin'));
  afterEach(() => client.query('rollback'));

  test('creates an account by phone, with no type and no details, and finds it again', async () => {
    const p = phone();
    const created = await repo.findOrCreateByPhone(p);
    expect(created).toMatchObject({ types: [], idVerified: false, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: false });

    expect((await repo.findOrCreateByPhone(p)).id).toBe(created.id);
    expect(await repo.findByPhone(p)).toEqual(created);
    expect(await repo.findById(created.id)).toEqual(created);
    expect(await repo.findByPhone(phone())).toBeNull();
  });

  test('updateTypes replaces the types', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    expect((await repo.updateTypes(id, ['client', 'worker']))?.types).toEqual(['client', 'worker']);
    expect((await repo.updateTypes(id, ['worker']))?.types).toEqual(['worker']);
    expect((await repo.findById(id))?.types).toEqual(['worker']);
  });

  test('updatePhotoPath saves and replaces the photo for the scoped user', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    const firstPath = `profile-photos/${id}/${randomUUID()}.jpg`;
    const secondPath = `profile-photos/${id}/${randomUUID()}.png`;
    expect(await repo.updatePhotoPath(id, firstPath)).toBe(true);
    expect((await repo.findById(id))?.photoPath).toBe(firstPath);
    expect(await repo.updatePhotoPath(id, secondPath)).toBe(true);
    expect((await repo.findById(id))?.photoPath).toBe(secondPath);
    expect(await repo.updatePhotoPath(randomUUID(), secondPath)).toBe(false);

    // Row-level security: another signed-in user cannot change this user's photo.
    const other = await repo.findOrCreateByPhone(phone());
    const changed = await db.asUser(other.id, (tx) => tx.query('update public.users set photo_path = $1 where id = $2', ['x', id]));
    expect(changed.rowCount).toBe(0);
    expect((await repo.findById(id))?.photoPath).toBe(secondPath);
  });

  test('saves settings with the first details update and keeps them on a rejected DOB change', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    const details = { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' };
    const settings = { language: 'en', notifications: { message: false } };

    expect(await repo.updateDetails(id, details, settings)).toMatchObject({ detailsComplete: true, settings });
    expect(await repo.updateDetails(id, { ...details, dateOfBirth: '2000-05-18' }, {
      notifications: { message: true },
    })).toBe('dob_locked');
    expect(await repo.readSettings(id)).toEqual(settings);
  });

  test('updateDetails sets detailsComplete and keeps the date of birth out of the account', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    const updated = await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' });
    expect(updated).toMatchObject({ detailsComplete: true });
    expect(JSON.stringify(updated)).not.toContain('2000');
    expect((await repo.findById(id))?.detailsComplete).toBe(true);
  });

  test('the date of birth is set once: names may change, another date is locked, the same date is a no-op', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' });

    expect(await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '1999-01-01' })).toBe('dob_locked');
    const same = await repo.updateDetails(id, { firstName: 'Thandiwe', surname: 'Tester', dateOfBirth: '2000-05-17' });
    expect(same).toMatchObject({ id, detailsComplete: true });
    const names = await db.asSystem((tx) => tx.query('select first_name, surname from users where id = $1', [id]));
    expect(names.rows[0]).toEqual({ first_name: 'Thandiwe', surname: 'Tester' });
    const dob = await db.asSystem((tx) => tx.query('select date_of_birth::text as dob from public.user_private_fields($1)', [id]));
    expect(dob.rows[0]).toEqual({ dob: '2000-05-17' });
  });

  test('updates names and settings without resending the saved date of birth', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' });
    const names = { firstName: 'Thandiwe', surname: 'Tester' };
    const settings = { notifications: { message: false } };
    expect(await repo.updateDetails(id, names, settings)).toMatchObject({ ...names, settings, detailsComplete: true });
    expect(await repo.findById(id)).toMatchObject(names);
    expect(await repo.readSettings(id)).toEqual({ language: 'en', ...settings });
    const dob = await db.asSystem((tx) => tx.query('select date_of_birth::text as dob from public.user_private_fields($1)', [id]));
    expect(dob.rows[0]).toEqual({ dob: '2000-05-17' });
  });

  test('database errors carry a code and constraint but no phone, name or date of birth', async () => {
    const p = phone();
    const { id } = await repo.findOrCreateByPhone(p);
    const failures = [
      db.asSystem((tx) => tx.query('insert into users (phone) values ($1)', [p])),
      db.asSystem((tx) => tx.query("update users set first_name = 'Zanele' where id = $1", [id])),
    ];
    for (const failure of failures) {
      const error = (await failure.then(
        () => null,
        (e: Error) => e,
      ))!;
      expect(error).toMatchObject({ name: 'DbError' });
      expect(JSON.stringify([error.message, error.stack, Object.values(error)])).not.toMatch(/Zanele|\+2782|1990|2000/);
    }
  });

  test('updates for an unknown id return null', async () => {
    const id = randomUUID();
    expect(await repo.updateDetails(id, { firstName: 'A', surname: 'B', dateOfBirth: '2000-01-01' })).toBeNull();
    expect(await repo.updateTypes(id, ['client'])).toBeNull();
    expect(await repo.findById(id)).toBeNull();
  });

  test('hasPayoutAccount reports only whether a payout exists', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    await db.asSystem((tx) => tx.query("update users set payout_recipient = 'token' where id = $1", [id]));
    const account = await repo.findById(id);
    expect(account?.hasPayoutAccount).toBe(true);
    expect(JSON.stringify(account)).not.toContain('token');
  });

  test('row-level security: user A cannot update or read the private fields of user B', async () => {
    const a = await repo.findOrCreateByPhone(phone());
    const b = await repo.findOrCreateByPhone(phone());
    await repo.updateDetails(b.id, { firstName: 'Bee', surname: 'Test', dateOfBirth: '1999-01-01' });

    const changed = await db.asUser(a.id, (tx) => tx.query("update users set is_client = true where id = $1", [b.id]));
    expect(changed.rowCount).toBe(0);
    expect((await repo.findById(b.id))?.types).toEqual([]);

    await expect(db.asUser(a.id, (tx) => tx.query('select date_of_birth from users where id = $1', [b.id]))).rejects.toMatchObject({ code: '42501' });
    // A's view of the private fields is A's own: no details yet, so nothing from B.
    const own = await db.asUser(a.id, (tx) => tx.query('select date_of_birth from public.current_user_private_fields()'));
    expect(own.rows).toEqual([{ date_of_birth: null }]);
  });

  test('a user cannot create accounts or set their own date of birth', async () => {
    const a = await repo.findOrCreateByPhone(phone());
    await expect(db.asUser(a.id, (tx) => tx.query('insert into users (phone) values ($1)', [phone()]))).rejects.toMatchObject({ code: '42501' });
    await expect(
      db.asUser(a.id, (tx) => tx.query("update users set first_name = 'X', surname = 'Y', date_of_birth = '2000-01-01' where id = $1", [a.id])),
    ).rejects.toMatchObject({ code: '42501' });
  });

  test('createDb sets the request context per transaction and clears it afterwards', async () => {
    const real = createDb(url!);
    const settings = "select current_setting('app.user_id', true) as u, current_setting('app.system', true) as s";
    const id = randomUUID();
    try {
      expect((await real.asUser(id, (tx) => tx.query(settings))).rows[0]).toEqual({ u: id, s: 'off' });
      expect((await real.asSystem((tx) => tx.query(settings))).rows[0]).toEqual({ u: '', s: 'on' });
      await expect(real.asUser(id, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
      expect((await real.asUser(id, (tx) => tx.query('select 1 as ok'))).rows[0]).toEqual({ ok: 1 });
    } finally {
      await real.end();
    }
  });
});

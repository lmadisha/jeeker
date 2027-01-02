import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { createDb, createSystemDb, sanitize } from '../db';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresUserRepository } from './user.repository.postgres';
import { AccountService } from './account.service';
import { postgresSignInAttempts } from './sign-in-attempts';

// Needs a migrated database and the jeeker_app login. Skipped when the variable is not set.
const url = process.env.TEST_APP_DATABASE_URL;
const adminUrl = process.env.TEST_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

test.skipIf(!url || !adminUrl || !systemUrl)('private account contact data is scoped to the owner and the money system', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db, systemDb);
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

test.skipIf(!url || !adminUrl || !systemUrl)('one Google account goes to one account, and a ticket to one request, on any instance', async () => {
  const pools = [createSystemDb(systemUrl!), createSystemDb(systemUrl!)];
  const dbs = pools.map((systemDb) => createDb(url!, systemDb));
  const [first, second] = pools.map((systemDb, i) => new PostgresUserRepository(dbs[i]!, systemDb)) as [PostgresUserRepository, PostgresUserRepository];
  const admin = new Client({ connectionString: adminUrl });
  const hex = () => randomUUID().replaceAll('-', '').repeat(2);
  const secret = randomUUID();
  const ids: string[] = [];
  await admin.connect();
  try {
    const subject = randomUUID();
    const sessions = [hex(), hex()] as const;
    // When Google answered: before the code sign-ins that follow.
    const answered = Date.now();
    for (const session of sessions) {
      const { id } = await first.findOrCreateByPhone(`test:${randomUUID()}`);
      ids.push(id);
      expect(await first.createSession(id, session)).toBe(true);
    }
    const added = await Promise.all([
      first.addSocial(sessions[0], 'google', subject, answered),
      second.addSocial(sessions[1], 'google', subject, answered),
    ]);
    expect([...added].sort()).toEqual([false, true]);
    expect(await second.findBySocial('google', subject)).toEqual({ id: ids[added.indexOf(true)] });
    expect(await second.findBySocial('google', randomUUID())).toBeNull();

    const [one, two] = [first, second].map((repo, i) => new AccountService(
      repo, undefined, Date.now, undefined, postgresSignInAttempts(pools[i]!), secret,
    )) as [AccountService, AccountService];
    // One millisecond ahead: the time has no microseconds, and the addition can be in the same millisecond.
    const at = Date.now() + 1;
    const ticket = { provider: 'google' as const, subject, id: randomUUID(), issuedAt: at, startedAt: at, expiresAt: Date.now() + 60_000 };
    expect(await one.signInBySocial(ticket, 'key')).toHaveProperty('token');
    expect(await two.signInBySocial(ticket, 'key')).toHaveProperty('token');
    expect(await two.signInBySocial(ticket, 'another')).toBe('ticket_used');
    expect(await two.signInBySocial(ticket)).toBe('ticket_used');
    const twice = { ...ticket, id: randomUUID() };
    const answers = await Promise.all([one.signInBySocial(twice, 'one'), two.signInBySocial(twice, 'two')]);
    expect(answers.filter((answer) => answer === 'ticket_used')).toHaveLength(1);

    // The account becomes staff during a sign-in. set_admin_level() locks the row in the same way.
    const owner = ids[added.indexOf(true)]!;
    await admin.query('begin');
    await admin.query('select 1 from public.users where id = $1 for update', [owner]);
    await admin.query(`update public.users set admin_level = 'support' where id = $1`, [owner]);
    const late = one.signInBySocial({ ...ticket, id: randomUUID() }, 'late');
    await vi.waitFor(async () => {
      const { rows } = await admin.query('select 1 from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))');
      expect(rows).not.toHaveLength(0);
    });
    await admin.query('commit');
    expect(await late).toBe('ticket_used');
    expect((await admin.query('select 1 from public.account_sessions where user_id = $1', [owner])).rows).toEqual([]);

    // The other account gets this Google account. A repeat of the first request does not lead into it.
    expect(await first.addSocial(sessions[added.indexOf(false)]!, 'google', subject, answered)).toBe(true);
    expect(await two.signInBySocial(ticket, 'key')).toBe('ticket_used');
    expect(await two.signInBySocial({ ...ticket, id: randomUUID(), startedAt: Date.now() + 1 }, 'key')).toHaveProperty('token');
  } finally {
    await admin.query('rollback');
    for (const db of dbs) await db.end();
    for (const systemDb of pools) await systemDb.end();
    await admin.query('delete from public.auth_identities where user_id = any($1)', [ids]);
    await admin.query('delete from public.users where id = any($1)', [ids]);
    await admin.end();
  }
});

/** Resolves once a statement waits for the lock between an account's erasure and its other writes. */
const someoneWaitsForAccount = (admin: Client, id: string) => vi.waitFor(async () => {
  const { rows: [result] } = await admin.query<{ waiting: boolean }>(
    `select exists (select 1 from pg_locks where locktype = 'advisory' and not granted
       and classid::bigint = ((hashtextextended($1, 160) >> 32) & 4294967295)
       and objid::bigint = (hashtextextended($1, 160) & 4294967295)) as waiting`,
    [id],
  );
  expect(result?.waiting).toBe(true);
});

test.skipIf(!url || !adminUrl || !systemUrl)('nothing of Google is left when it is removed while somebody signs in with it, adds it or becomes staff', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db, systemDb);
  const hex = () => randomUUID().replaceAll('-', '').repeat(2);
  const subject = randomUUID();
  const { id } = await repo.findOrCreateByEmail(`${randomUUID()}@example.net`);
  await admin.connect();
  /** A new code session with Google added. */
  const add = async () => {
    const answered = Date.now();
    const code = hex();
    expect(await repo.createSession(id, code)).toBe(true);
    expect(await repo.addSocial(code, 'google', subject, answered)).toBe(true);
    return code;
  };
  /** The answer of `late`, which comes before the transaction with `first` and `then` has ended. */
  const during = async <T>(first: [string, unknown[]], late: () => Promise<T>, then = 'select 1') => {
    await admin.query('begin');
    expect(Object.values((await admin.query(...first)).rows[0]!)).not.toContain(false);
    const answer = late();
    await vi.waitFor(async () => {
      const { rows } = await admin.query('select 1 from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))');
      expect(rows).not.toEqual([]);
    });
    await admin.query(then);
    await admin.query('commit');
    const result = await answer;
    expect((await admin.query(
      `select (select count(*)::int from public.auth_identities where user_id = $1) as identities,
         (select count(*)::int from public.account_sessions where user_id = $1 and provider = 'google') as sessions`,
      [id],
    )).rows).toEqual([{ identities: 0, sessions: 0 }]);
    return result;
  };
  const removal = (session: string): [string, unknown[]] => [`select public.remove_sign_in_provider($1, $2, 'google')`, [id, session]];
  try {
    let code = await add();
    expect(await during(removal(code), () => repo.createSocialSession(id, hex(), 'google', subject, Date.now() + 1))).toBe(false);
    code = await add();
    expect(await during(removal(code), () => repo.addSocial(code, 'google', subject, 0))).toBe(false);
    code = await add();
    await during([`select public.create_provider_session($1, $2, 'google', $3, $4)`, [id, hex(), subject, new Date(Date.now() + 1)]],
      () => repo.removeSocial(id, code, 'google'));
    code = await add();
    await during(['select 1 from public.users where id = $1 for update', [id]], () => repo.removeSocial(id, code, 'google'),
      `update public.users set admin_level = 'support' where id = '${id}'`);
    expect((await admin.query('select kind, count(*)::int from public.email_outbox where user_id = $1 group by kind order by kind', [id])).rows)
      .toEqual([{ kind: 'google_added', count: 4 }, { kind: 'google_removed', count: 4 }]);
  } finally {
    await admin.query('rollback');
    await db.end();
    await systemDb.end();
    await admin.query('delete from public.auth_identities where user_id = $1', [id]);
    await admin.query('delete from public.users where id = $1', [id]);
    await admin.end();
  }
});

test.skipIf(!url || !adminUrl || !systemUrl)('an account that is erased during sign-in gets no session', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db, systemDb);
  const phone = `test:${randomUUID()}`;
  const digest = randomUUID().replaceAll('-', '').repeat(2);
  await admin.connect();
  const ids: string[] = [];
  try {
    const { id } = await repo.findOrCreateByPhone(phone);
    ids.push(id);
    expect(await repo.createSession(id, digest)).toBe(true);
    // The erasure has its lock but has not freed the phone yet: sign-in still finds this account.
    await admin.query('begin');
    await admin.query('select pg_advisory_xact_lock(hashtextextended($1, 160))', [id]);
    expect(await repo.findOrCreateByPhone(phone)).toEqual({ id });
    const late = randomUUID().replaceAll('-', '').repeat(2);
    const session = repo.createSession(id, late);
    await someoneWaitsForAccount(admin, id);
    await admin.query('select public.begin_account_erasure($1, $1, true)', [digest]);
    await admin.query('commit');
    expect(await session).toBe(false);
    expect(await repo.findBySession(late)).toBeNull();
    // The phone is free now, so signing in again starts a new account.
    const next = await repo.findOrCreateByPhone(phone);
    ids.push(next.id);
    expect(next.id).not.toBe(id);
  } finally {
    await admin.query('rollback');
    await db.end();
    await systemDb.end();
    await admin.query('delete from public.users where id = any($1)', [ids]);
    await admin.end();
  }
});

test.skipIf(!url || !adminUrl || !systemUrl)('erasure waits for an in-flight profile upload and refuses later writes', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db, systemDb);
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
      await someoneWaitsForAccount(admin, id);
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
    await systemDb.end();
    await admin.query('delete from public.users where id = $1', [id]);
    await admin.end();
  }
});

test.skipIf(!url || !adminUrl || !systemUrl)('two first saves at the same time set one date of birth', async () => {
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(url!, systemDb);
  const admin = new Client({ connectionString: adminUrl });
  const repo = new PostgresUserRepository(db, systemDb);
  await admin.connect();
  let id: string | undefined;
  try {
    ({ id } = await repo.findOrCreateByPhone(`test:${randomUUID()}`));
    const names = { firstName: 'Thandi', surname: 'Test' };
    const results = await Promise.all([
      repo.updateDetails(id, { ...names, dateOfBirth: '2000-05-17' }),
      repo.updateDetails(id, { ...names, dateOfBirth: '2000-05-18' }),
    ]);
    expect(results.filter((result) => result === 'dob_locked')).toHaveLength(1);
    expect(results.filter((result) => typeof result === 'object' && result?.id === id)).toHaveLength(1);
  } finally {
    await db.end();
    await systemDb.end();
    if (id) await admin.query('delete from public.users where id = $1', [id]);
    await admin.end();
  }
});

describe.skipIf(!hasTestDatabase)('PostgresUserRepository (jeeker_app, row-level security on)', () => {
  // Everything runs in one outer transaction that is rolled back, so no row is left behind.
  const { client, db, systemDb } = testDatabase();
  const repo = new PostgresUserRepository(db, systemDb);
  const phone = () => `+2782${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const dateOfBirth = async (id: string) =>
    (await client.query('select date_of_birth::text as dob from public.users where id = $1', [id])).rows[0];

  beforeAll(() => client.connect());
  afterAll(() => client.end());
  beforeEach(() => client.query('begin'));
  afterEach(() => client.query('rollback'));

  test('creates an account by phone, with no type and no details, and finds it again', async () => {
    const p = phone();
    const created = await repo.findOrCreateByPhone(p);
    expect(await repo.findById(created.id))
      .toMatchObject({ types: [], idVerified: false, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: false });

    expect(await repo.findOrCreateByPhone(p)).toEqual(created);
  });

  test('a session belongs to its account until it ends', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    const digest = randomUUID().replaceAll('-', '').repeat(2);
    expect(await repo.createSession(id, digest)).toBe(true);
    expect(await repo.findBySession(digest)).toEqual(await repo.findById(id));
    expect(await repo.findBySession(randomUUID().replaceAll('-', '').repeat(2))).toBeNull();
    await client.query("update public.account_sessions set expires_at = now() - interval '1 day' where digest = $1", [digest]);
    expect(await repo.findBySession(digest)).toBeNull();
    expect(await repo.createSession(randomUUID(), randomUUID().replaceAll('-', '').repeat(2))).toBe(false);
  });

  test('Google is added after its answer, signs in with a later one, and only the session that removes it stays', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    const [code, here, elsewhere] = [1, 2, 3].map(() => randomUUID().replaceAll('-', '').repeat(2)) as [string, string, string];
    const subject = randomUUID();
    const [before, after] = [Date.now() - 60_000, Date.now() + 60_000];
    await repo.createSession(id, code);
    expect(await repo.addSocial(code, 'google', subject, after)).toBe(false);
    expect(await repo.addSocial(code, 'google', subject, before)).toBe(true);
    expect(await repo.createSocialSession(id, here, 'google', subject, before)).toBe(false);
    expect(await repo.createSocialSession(id, here, 'google', subject, after)).toBe(true);
    expect(await repo.createSocialSession(id, elsewhere, 'google', subject, after)).toBe(true);
    expect(await repo.readEmail(id)).toMatchObject({ socialProviders: ['google'] });
    await repo.removeSocial(id, here, 'google');
    expect(await repo.readEmail(id)).toMatchObject({ socialProviders: [] });
    const owners = [];
    for (const digest of [code, here, elsewhere]) owners.push((await repo.findBySession(digest))?.id);
    expect(owners).toEqual([id, id, undefined]);
  });

  test('a request cannot call the sign-in functions', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    const calls: [string, unknown[]][] = [
      ['select public.sign_in_by_phone($1)', [phone()]],
      ['select public.sign_in_by_email($1)', [`${id}@example.net`]],
      ['select public.sign_in_by_provider($1, $2)', ['google', 'subject']],
      ['select public.add_sign_in_provider($1, $2, $3, $4)', ['digest', 'google', 'subject', new Date()]],
      ['select public.create_provider_session($1, $2, $3, $4, $5)', [id, 'digest', 'google', 'subject', new Date()]],
      ['select public.remove_sign_in_provider($1, $2, $3)', [id, 'digest', 'google']],
      ['select public.create_account_session($1, $2)', [id, 'digest']],
      ['select * from public.begin_account_erasure($1, $2, true)', ['session', 'request']],
      ['select * from public.pending_account_erasures()', []],
      ['select public.finish_account_erasure($1)', [id]],
      ['select public.account_session_user($1)', ['digest']],
    ];
    for (const [sql, params] of calls) {
      await expect(db.asUser(id, (tx) => tx.query(sql, params)), sql).rejects.toMatchObject({ code: '42501' });
    }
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
    await expect(repo.updatePhotoPath(randomUUID(), secondPath)).rejects.toMatchObject({ code: 'JK007' });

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

    // Names and settings are one transaction: refused settings leave the account as it was.
    await expect(repo.updateDetails(id, details, { language: 'xx' })).rejects.toMatchObject({ code: '23514' });
    expect(await repo.findById(id)).toMatchObject({ detailsComplete: false });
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

  test('the owner reads their phone number and surname in every answer about their account', async () => {
    const p = phone();
    const { id } = await repo.findOrCreateByPhone(p);
    const own = { phone: p, surname: 'Test', detailsComplete: true };
    const updated = await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' });
    expect(updated).toMatchObject(own);
    expect(await repo.findById(id)).toMatchObject(own);
    // The session reads through another function.
    const digest = randomUUID().replaceAll('-', '').repeat(2);
    await repo.createSession(id, digest);
    expect(await repo.findBySession(digest)).toMatchObject(own);
  });

  test('the date of birth is set once: names may change, another date is locked, the same date is a no-op', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' });

    expect(await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '1999-01-01' })).toBe('dob_locked');
    const same = await repo.updateDetails(id, { firstName: 'Thandiwe', surname: 'Tester', dateOfBirth: '2000-05-17' });
    expect(same).toMatchObject({ id, detailsComplete: true });
    const names = await client.query('select first_name, surname from users where id = $1', [id]);
    expect(names.rows[0]).toEqual({ first_name: 'Thandiwe', surname: 'Tester' });
    expect(await dateOfBirth(id)).toEqual({ dob: '2000-05-17' });
  });

  test('updates names and settings without resending the saved date of birth', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    await repo.updateDetails(id, { firstName: 'Thandi', surname: 'Test', dateOfBirth: '2000-05-17' });
    const names = { firstName: 'Thandiwe', surname: 'Tester' };
    const settings = { notifications: { message: false } };
    expect(await repo.updateDetails(id, names, settings)).toMatchObject({ ...names, settings, detailsComplete: true });
    expect(await repo.findById(id)).toMatchObject(names);
    expect(await repo.readSettings(id)).toEqual({ language: 'en', ...settings });
    expect(await dateOfBirth(id)).toEqual({ dob: '2000-05-17' });
  });

  test('database errors carry a code and constraint but no phone, name or date of birth', async () => {
    const p = phone();
    const { id } = await repo.findOrCreateByPhone(p);
    // Functions, run one after the other: they share one connection. The duplicate phone goes last,
    // because it is the owner's and leaves the transaction aborted.
    const failures = [
      () => db.asUser(id, (tx) => tx.query("update users set first_name = 'Zanele' where id = $1", [id])),
      () => db.asUser(id, (tx) => tx.query("update users set email = 'Zanele' where id = $1", [id])),
      () => client.query('insert into users (phone) values ($1)', [p]).catch((error) => { throw sanitize(error); }),
    ];
    for (const failure of failures) {
      const error = (await failure().then(
        () => null,
        (e: Error) => e,
      ))!;
      expect(error).toMatchObject({ name: 'DbError' });
      expect(JSON.stringify([error.message, error.stack, Object.values(error)])).not.toMatch(/Zanele|\+2782|1990|2000/);
    }
  });

  test('an id without an account is refused, not treated as an erased account', async () => {
    const id = randomUUID();
    for (const call of [
      () => repo.updateDetails(id, { firstName: 'A', surname: 'B', dateOfBirth: '2000-01-01' }),
      () => repo.updateTypes(id, ['client']),
      () => repo.findById(id),
    ]) await expect(call()).rejects.toMatchObject({ code: 'JK007' });
  });

  test('hasPayoutAccount reports only whether a payout exists', async () => {
    const { id } = await repo.findOrCreateByPhone(phone());
    await client.query("update users set payout_recipient = 'token' where id = $1", [id]);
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

  test('a user cannot create accounts, and sets their date of birth once', async () => {
    const a = await repo.findOrCreateByPhone(phone());
    await expect(db.asUser(a.id, (tx) => tx.query('insert into users (phone) values ($1)', [phone()]))).rejects.toMatchObject({ code: '42501' });
    const save = (details: string) => db.asUser(a.id, (tx) => tx.query(`update users set ${details} where id = $1`, [a.id]));
    expect((await save("first_name = 'X', surname = 'Y', date_of_birth = '2000-01-01'")).rowCount).toBe(1);
    await expect(save("date_of_birth = '2000-01-02'")).rejects.toMatchObject({ code: '42501' });
    await expect(save('first_name = null, surname = null, date_of_birth = null')).rejects.toMatchObject({ code: '42501' });
  });

  test.skipIf(!url || !adminUrl || !systemUrl)('createDb sets the request context per transaction and clears it afterwards', async () => {
    const systemDb = createSystemDb(systemUrl!);
    const real = createDb(url!, systemDb);
    // A real, committed account: a request without one is refused.
    const admin = new Client({ connectionString: adminUrl });
    const settings = "select nullif(current_setting('app.user_id', true), '') as u";
    const id = randomUUID();
    await admin.connect();
    try {
      await admin.query('insert into users (id, phone) values ($1, $2)', [id, `test:${id}`]);
      expect((await real.asUser(id, (tx) => tx.query(settings))).rows[0]).toEqual({ u: id });
      expect((await real.asVisitor((tx) => tx.query(settings))).rows[0]).toEqual({ u: null });
      await expect(real.asVisitor((tx) => tx.query('select * from public.no_such_table'))).rejects.toMatchObject({ name: 'DbError' });
      await expect(real.asUser(id, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
      expect((await real.asUser(id, (tx) => tx.query('select 1 as ok'))).rows[0]).toEqual({ ok: 1 });
    } finally {
      await real.end();
      await systemDb.end();
      await admin.query('delete from users where id = $1', [id]);
      await admin.end();
    }
  });
});

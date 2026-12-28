import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { PROFILE_PHOTO_MAX_BYTES, PROOF_PHOTO_MAX_COUNT, type Booking, type BookingListItem, type HireApplicationResponse } from '@jeeker/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { createDb, createSystemDb } from '../db';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresProfileRepository } from '../profiles/profile.repository.postgres';
import { PayoutDispatcher } from '../payouts/dispatcher';
import { createApiServer } from '../server';
import { PostgresBookingRepository } from './booking.repository.postgres';

interface Body {
  booking: HireApplicationResponse['booking'] & { proof_photos?: { id: string; url: string }[] };
  error: { code: string };
}

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !appUrl || !systemUrl)(
  'PostgresBookingRepository (jeeker_app, row-level security on)',
  () => {
    const owner = new Client({ connectionString: url });
    const systemDb = systemUrl ? createSystemDb(systemUrl) : undefined;
    const db = createDb(appUrl!, systemDb!);
    const clientId = randomUUID();
    const categoryId = randomUUID();
    const jobId = randomUUID();
    const applicants = Array.from({ length: 2 }, () => ({
      workerId: randomUUID(),
      offeringId: randomUUID(),
      applicationId: randomUUID(),
    }));
    const readJobId = randomUUID();
    const readApplicationId = randomUUID();
    const users = new InMemoryUserRepository(
      [clientId, ...applicants.map((applicant) => applicant.workerId)].map((id) => ({
        id,
        types: id === clientId ? ['client'] : ['client', 'worker'],
        idVerified: true,
        hasPayoutAccount: false,
        adminLevel: null,
        suspended: false,
        detailsComplete: true,
      })),
    );
    const auth = new FakeAuthAdapter({
      owner: clientId,
      applicant: applicants[0]!.workerId,
      other: applicants[1]!.workerId,
    });
    const paymentProvider = new FakePaymentProvider('test-only-secret');
    const createCheckout = paymentProvider.createCheckout.bind(paymentProvider);
    const checkout = vi.spyOn(paymentProvider, 'createCheckout');
    const bookings = new PostgresBookingRepository(db);
    const storage = new FakeStorageAdapter();
    const payouts = systemDb ? new PayoutDispatcher(systemDb, paymentProvider, { mode: 'test' }) : undefined;
    const now = vi.fn(Date.now);
    const server = createApiServer({ auth, users, bookings, paymentProvider, storage, systemDb, payouts, now });
    let fixtureCommitted = false;
    let readFixtureFunded = false;
    let disputeFixtureFunded = false;
    let disputeBookingId: string | undefined;

    beforeAll(async () => {
      await owner.connect();
      // Fail before creating fixtures when the configured database is missing the review migration.
      await owner.query('select 1 from public.reviews limit 0');
      await owner.query('begin');
      try {
        await owner.query(
          `insert into users (id, phone, first_name, surname, date_of_birth, is_client, id_verified, email, email_verified_at)
           values ($1, $2, 'Cleo', 'Private', '1990-01-01', true, true, $3, now())`,
          [clientId, `test:${clientId}`, `${clientId}@example.net`],
        );
        await owner.query('insert into categories (id, name) values ($1, $2)', [
          categoryId,
          `Hiring test ${categoryId}`,
        ]);
        await owner.query(
          `insert into jobs (
           id, client_id, category_id, title, description, starts_at, location,
           address, price_cents, currency, status, workers_needed
         ) values ($1, $2, $3, 'Hiring test job', 'Fixture', now() + interval '1 day',
                   'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 100000, 'ZAR', 'open', 2)`,
          [jobId, clientId, categoryId],
        );
        for (const { workerId, offeringId, applicationId } of applicants) {
          await owner.query(
            `insert into users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, id_verified, email, email_verified_at)
             values ($1, $2, 'Wade', 'Private', '1990-01-01', true, true, true, $3, now())`,
            [workerId, `test:${workerId}`, `${workerId}@example.net`],
          );
          await owner.query(
            `insert into offerings (id, worker_id, category_id, base_location)
           values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
            [offeringId, workerId, categoryId],
          );
          await owner.query(
            'insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
            [applicationId, jobId, workerId, offeringId],
          );
        }
        await owner.query(
          `insert into jobs (
             id, client_id, category_id, title, description, starts_at, location,
             address, area, price_cents, currency, status, workers_needed
           )
           select $1, client_id, category_id, 'Booking read test job', description,
                  starts_at - interval '2 days', location, '1 Fixture Street', 'Claremont',
                  price_cents, currency, status, workers_needed
             from jobs where id = $2`,
          [readJobId, jobId],
        );
        await owner.query(
          'insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
          [readApplicationId, readJobId, applicants[0]!.workerId, applicants[0]!.offeringId],
        );
        await owner.query('commit');
        fixtureCommitted = true;
      } catch (error) {
        await owner.query('rollback');
        throw error;
      }
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
    });

    afterAll(async () => {
      try {
        if (server.listening) {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeAllConnections();
          });
        }
        if (!fixtureCommitted) return;
        await owner.query('begin');
        try {
          // The funded booking stays (append-only ledger), but its open dispute must not clutter the admin queue.
          if (disputeBookingId) await owner.query('delete from disputes where booking_id = $1', [disputeBookingId]);
          const jobIds = readFixtureFunded ? [jobId] : [jobId, readJobId];
          await owner.query('delete from reviews where booking_id in (select id from bookings where job_id = any($1::uuid[]))', [jobIds]);
          await owner.query('delete from bookings where job_id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from applications where job_id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from jobs where id = any($1::uuid[])', [jobIds]);
          // Keep shared dependencies while funded fixtures have append-only ledger entries.
          if (!readFixtureFunded && !disputeFixtureFunded) {
            await owner.query('delete from offerings where category_id = $1', [categoryId]);
            await owner.query('delete from categories where id = $1', [categoryId]);
            await owner.query('delete from users where id = any($1::uuid[])', [
              [clientId, ...applicants.map(({ workerId }) => workerId)],
            ]);
          }
          await owner.query('commit');
        } catch (error) {
          await owner.query('rollback');
          throw error;
        }
      } finally {
        await Promise.all([owner.end(), db.end(), systemDb?.end()]);
      }
    });

    async function hire(id: string, token = 'owner') {
      const address = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/applications/${id}/hire`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': randomUUID() },
      });
      return { status: response.status, body: (await response.json()) as Body };
    }

    async function read(path: string, token: string) {
      const address = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/bookings${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return {
        status: response.status,
        body: (await response.json()) as { booking: Booking; bookings: BookingListItem[]; error: Body['error'] },
      };
    }

    async function complete(id: string, action: 'proof-photos' | 'mark-done', body?: Buffer<ArrayBuffer>) {
      const address = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/bookings/${id}/${action}`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer applicant',
          'Idempotency-Key': randomUUID(),
          ...(body && { 'Content-Type': 'image/png' }),
        },
        ...(body && { body }),
      });
      return { status: response.status, body: (await response.json()) as Body & { id?: string } };
    }

    test('a client cannot hire against a job they do not own', async () => {
      const id = applicants[0]!.applicationId;
      const visible = await hire(id, 'applicant');
      expect(visible.status).toBe(403);
      expect(visible.body.error.code).toBe('forbidden');
      const hidden = await hire(id, 'other');
      expect(hidden.status).toBe(404);
      expect(hidden.body.error.code).toBe('not_found');
    });

    test('two concurrent hires for pending applicants result in exactly one committed booking', async () => {
      let rowsAtCheckout: unknown;
      checkout.mockImplementationOnce(async (request) => {
        const result = await db.asUser(clientId, (tx) =>
          tx.query('select status from public.bookings where id = $1', [request.reference]),
        );
        rowsAtCheckout = result.rows;
        return createCheckout(request);
      });
      const results = await Promise.all(applicants.map(({ applicationId }) => hire(applicationId)));
      expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(results.find(({ status }) => status === 409)?.body.error.code).toBe('invalid_state');
      const { id, expires_at } = results.find(({ status }) => status === 201)!.body.booking;
      const result = await db.asUser(clientId, (tx) =>
        tx.query<{ expires_at: Date }>(
          `select b.id, b.status, b.expires_at, a.status as application_status,
                  extract(epoch from b.expires_at - b.created_at)::int as payment_window_seconds
       from public.bookings b join public.applications a on a.id = b.application_id
       where b.job_id = $1`,
          [jobId],
        ),
      );
      expect(result.rows).toEqual([
        {
          id,
          status: 'awaiting_payment',
          expires_at: expect.any(Date),
          application_status: 'pending',
          payment_window_seconds: 30 * 60,
        },
      ]);
      expect(expires_at).toBe(result.rows[0]!.expires_at.toISOString());
      expect(rowsAtCheckout).toEqual([{ status: 'awaiting_payment' }]);
      expect(checkout).toHaveBeenCalledExactlyOnceWith({
        reference: id,
        amount: { cents: 115000, currency: 'ZAR' },
        idempotencyKey: `checkout:${id}`,
        expiresAt: expires_at,
      });
    });

    test('the Postgres repository hides the address for awaiting-payment and cancelled bookings', async () => {
      const hired = await hire(readApplicationId);
      expect(hired.status).toBe(201);
      const id = hired.body.booking.id;
      try {
        for (const status of ['awaiting_payment', 'cancelled']) {
          if (status === 'cancelled') {
            await owner.query("update bookings set status = 'cancelled' where id = $1", [id]);
          }
          for (const userId of [clientId, applicants[0]!.workerId]) {
            expect(await bookings.find(userId, id)).toMatchObject({
              booking: { status, job: { title: 'Booking read test job', address: null } },
            });
          }
        }
      } finally {
        await owner.query('delete from bookings where id = $1', [id]);
      }
    });

    test('an expired unpaid cancellation stays out of worker booking reads', async () => {
      const hired = await hire(readApplicationId);
      expect(hired.status).toBe(201);
      const { id } = hired.body.booking;
      try {
        await owner.query("update bookings set status = 'cancelled' where id = $1", [id]);
        expect((await read('', 'applicant')).body.bookings).toContainEqual(expect.objectContaining({ id }));
        expect((await read(`/${id}`, 'applicant')).status).toBe(200);

        await owner.query("update bookings set expires_at = now() - interval '1 minute' where id = $1", [id]);
        expect((await read('', 'applicant')).body.bookings).not.toContainEqual(expect.objectContaining({ id }));
        expect((await read(`/${id}`, 'applicant')).status).toBe(404);
        expect((await read('', 'owner')).body.bookings).toContainEqual(expect.objectContaining({ id }));
        expect((await read(`/${id}`, 'owner')).body.booking.status).toBe('cancelled');
      } finally {
        await owner.query('delete from bookings where id = $1', [id]);
      }
    });

    test('the API rehires the same pending application after its unpaid booking expires', async () => {
      const { rows: [job] } = await owner.query<{ starts_at: string }>(
        'select starts_at::text from jobs where id = $1', [readJobId],
      );
      const hired = await hire(readApplicationId);
      expect(hired.status).toBe(201);
      const { id } = hired.body.booking;
      try {
        // Apply the sweep's outcome only to this fixture while other integration suites share the DB.
        await owner.query(
          "update bookings set status = 'cancelled', expires_at = now() - interval '1 minute' where id = $1",
          [id],
        );
        const { rows: [moved] } = await owner.query<{ starts_at: Date }>(
          "update jobs set starts_at = starts_at + interval '1 hour' where id = $1 returning starts_at", [readJobId],
        );
        const start = moved!.starts_at.toISOString();
        const old = await read(`/${id}`, 'owner');
        expect(old.status).toBe(200);
        const { original_starts_at } = old.body.booking;
        expect(original_starts_at).toBe(new Date(job!.starts_at).toISOString());
        expect(start).toBe(new Date(Date.parse(original_starts_at!) + 3_600_000).toISOString());
        expect(old.body.booking).toMatchObject({ status: 'cancelled', job: { starts_at: original_starts_at } });
        expect((await read('', 'owner')).body.bookings.find((booking) => booking.id === id))
          .toMatchObject({ job: { starts_at: original_starts_at } });

        const rehired = await hire(readApplicationId);
        expect(rehired.status).toBe(201);
        expect(rehired.body.booking).toMatchObject({ status: 'awaiting_payment', job_id: readJobId });
        expect(rehired.body.booking.id).not.toBe(id);
        expect((await read(`/${rehired.body.booking.id}`, 'owner')).body.booking)
          .toMatchObject({ original_starts_at: start, job: { starts_at: start } });
        expect((await hire(readApplicationId)).status).toBe(409);
      } finally {
        await owner.query('delete from bookings where application_id = $1', [readApplicationId]);
        await owner.query('update jobs set starts_at = $2 where id = $1', [readJobId, job!.starts_at]);
      }
    });

    test('booking reads, proof upload and mark-done use the party’s database context', async () => {
      const hired = await hire(readApplicationId);
      expect(hired.status).toBe(201);
      const id = hired.body.booking.id;
      const workerId = applicants[0]!.workerId;
      const path = `/${id}`;
      const { rows } = await owner.query<{ starts_at: Date }>(
        'select starts_at from jobs where id = $1',
        [readJobId],
      );
      const job = {
        title: 'Booking read test job',
        starts_at: rows[0]!.starts_at.toISOString(),
        area: 'Claremont',
      };
      const { fee_cents, total_cents, ...hiredFields } = hired.body.booking;
      const booking = { ...hiredFields, application_id: readApplicationId, original_starts_at: job.starts_at };
      const clientAmounts = { fee_cents, total_cents };
      const emptyCompletion = {
        marked_done_at: null,
        auto_release_at: null,
        proof_photos: [],
        dispute: null,
        review: { mine: null, theirs: null, window_ends_at: null },
      };
      const workerDetail = { role: 'worker', other_party: { id: clientId, first_name: 'Cleo' } };
      const clientDetail = { role: 'client', other_party: { id: workerId, first_name: 'Wade' } };
      for (const [token, detail] of [
        ['owner', clientDetail],
        ['applicant', workerDetail],
      ] as const) {
        const unpaid = await read(path, token);
        expect(unpaid.status).toBe(200);
        expect(unpaid.body).toEqual({
          booking: {
            ...booking,
            ...(token === 'owner' && clientAmounts),
            ...detail,
            ...emptyCompletion,
            contact: null,
            job: { ...job, address: null },
          },
        });
      }
      expect((await read(path, 'other')).status).toBe(404);

      // A filled job is hidden from the worker by RLS until their booking is funded.
      await owner.query("update jobs set status = 'filled' where id = $1", [readJobId]);
      const hiddenJob = await read(path, 'applicant');
      expect(hiddenJob.status).toBe(200);
      expect(hiddenJob.body.booking).toMatchObject({
        job: { title: null, starts_at: job.starts_at, area: null, address: null },
      });

      await owner.query('begin');
      try {
        await owner.query(
          `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
           values ($1, 'hold', 115000, 'ZAR', $2)`,
          [id, randomUUID()],
        );
        await owner.query("update bookings set status = 'funded', funded_at = original_starts_at - interval '21 hours' where id = $1", [
          id,
        ]);
        await owner.query('commit');
        readFixtureFunded = true;
      } catch (error) {
        await owner.query('rollback');
        throw error;
      }

      // Query as of 20 hours before the original start through both party identities.
      const quotedAt = new Date(Date.parse(job.starts_at) - 20 * 3_600_000);
      now.mockReturnValue(quotedAt.getTime());
      try {
        const clientQuote = await read(`${path}/cancellation-quote`, 'owner');
        expect(clientQuote.status).toBe(200);
        expect(clientQuote.body).toEqual({
          quote: {
            band: 'partial', refund_cents: 86250, worker_cents: 25000, platform_cents: 3750,
            currency: 'ZAR', quoted_at: quotedAt.toISOString(),
          },
        });
        const workerQuote = await read(`${path}/cancellation-quote`, 'applicant');
        expect(workerQuote.status).toBe(200);
        expect(workerQuote.body).toEqual({
          quote: {
            band: 'worker', refund_cents: 115000, worker_cents: 0, platform_cents: 0,
            currency: 'ZAR', quoted_at: quotedAt.toISOString(),
          },
        });
      } finally {
        now.mockImplementation(Date.now);
      }

      // This funded fixture started yesterday. Its parties get a conflict; outsiders get no record.
      for (const token of ['owner', 'applicant']) {
        const quote = await read(`${path}/cancellation-quote`, token);
        expect(quote.status).toBe(409);
        expect(quote.body.error.code).toBe('not_cancellable');
      }
      const outsiderQuote = await read(`${path}/cancellation-quote`, 'other');
      expect(outsiderQuote.status).toBe(404);
      expect(outsiderQuote.body.error.code).toBe('not_found');

      const funded = await read(path, 'applicant');
      expect(funded.status).toBe(200);
      expect(funded.body).toEqual({
        booking: {
          ...booking,
          ...workerDetail,
          ...emptyCompletion,
          status: 'funded',
          funded_at: expect.any(String),
          job: { ...job, address: '1 Fixture Street' },
          contact: { first_name: 'Cleo', phone: `test:${clientId}` },
        },
      });
      const fundedForClient = await read(path, 'owner');
      expect(fundedForClient.status).toBe(200);
      expect(fundedForClient.body.booking).toMatchObject({
        contact: { first_name: 'Wade', phone: `test:${workerId}` },
      });
      expect((await read(path, 'other')).status).toBe(404);

      const expectedListItem = {
        id,
        status: 'funded',
        price_cents: 100000,
        currency: 'ZAR',
        job: { title: job.title, starts_at: job.starts_at },
      };
      for (const [token, role, firstName] of [
        ['owner', 'client', 'Wade'],
        ['applicant', 'worker', 'Cleo'],
      ] as const) {
        const list = await read('', token);
        expect(list.status).toBe(200);
        expect(list.body.bookings.find((row) => row.id === id)).toEqual({
          ...expectedListItem,
          ...(role === 'client' && clientAmounts),
          role,
          other_party: { first_name: firstName },
        });
      }
      const unrelated = await read('', 'other');
      expect(unrelated.status).toBe(200);
      expect(unrelated.body.bookings.map((row) => row.id)).not.toContain(id);

      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQMAAAAl21bKAAAAA1BMVEX/AAAZ4gk3AAAACklEQVQI12NgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==', 'base64');
      await owner.query('begin');
      try {
        const insert = (size: number) => owner.query(
          `insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
           values ($1, $2, $3, 'image/png', $4)`,
          [id, workerId, randomUUID(), size],
        );
        await insert(PROFILE_PHOTO_MAX_BYTES);
        await expect(insert(PROFILE_PHOTO_MAX_BYTES + 1)).rejects.toMatchObject({ code: '23514' });
      } finally {
        await owner.query('rollback');
      }

      const put = storage.put.bind(storage);
      const putPhoto = vi.spyOn(storage, 'put').mockImplementationOnce(async (...args) => {
        // A second connection can acquire the parent row lock while storage is running.
        await owner.query('select id from bookings where id = $1 for update nowait', [id]);
        await put(...args);
      });
      const firstUpload = await complete(id, 'proof-photos', png);
      expect(firstUpload.status).toBe(201);

      // Let every request pass the pre-check so the database must enforce the limit.
      let releaseUploads!: () => void;
      const allUploadsStaged = new Promise<void>((resolve) => { releaseUploads = resolve; });
      let staged = 0;
      putPhoto.mockImplementation(async (...args) => {
        await put(...args);
        staged += 1;
        if (staged === PROOF_PHOTO_MAX_COUNT) releaseUploads();
        await allUploadsStaged;
      });
      const deletePhoto = vi.spyOn(storage, 'delete');
      const parallelUploads = await Promise.all(
        Array.from({ length: PROOF_PHOTO_MAX_COUNT }, () => complete(id, 'proof-photos', png)),
      );
      expect(parallelUploads.map(({ status }) => status).sort()).toEqual([
        ...Array.from({ length: PROOF_PHOTO_MAX_COUNT - 1 }, () => 201), 409,
      ]);
      expect(deletePhoto).toHaveBeenCalledTimes(1);
      expect(parallelUploads.find(({ status }) => status === 409)?.body.error.code).toBe('invalid_state');
      const uploadedIds = [firstUpload, ...parallelUploads].flatMap(({ status, body }) => status === 201 ? [body.id] : []).sort();
      const completed = await complete(id, 'mark-done');
      expect(completed.status).toBe(200);
      expect(completed.body.booking).toMatchObject({
        status: 'marked_done',
        marked_done_at: expect.any(String),
        auto_release_at: expect.any(String),
      });

      const lateUpload = await complete(id, 'proof-photos', png);
      expect(lateUpload.status).toBe(409);
      expect(lateUpload.body.error.code).toBe('invalid_state');
      for (const token of ['owner', 'applicant']) {
        const detail = await read(path, token);
        expect(detail.status).toBe(200);
        expect(detail.body.booking.status).toBe('marked_done');
        expect(detail.body.booking.proof_photos?.map((photo) => photo.id).sort()).toEqual(uploadedIds);
        expect(typeof detail.body.booking.proof_photos?.[0]?.url).toBe('string');
      }
      const persisted = await owner.query(
        `select b.auto_release_at = b.marked_done_at + interval '48 hours' as release_matches,
                p.uploaded_by, p.content_type, p.size_bytes
           from bookings b join booking_proof_photos p on p.booking_id = b.id
          where b.id = $1`,
        [id],
      );
      expect(persisted.rows).toEqual(Array.from({ length: PROOF_PHOTO_MAX_COUNT }, () => ({
        release_matches: true,
        uploaded_by: workerId,
        content_type: 'image/png',
        size_bytes: png.length,
      })));
    });

    test('the scheduled sweep skips a disputed booking even after its release deadline', async () => {
      const disputeJobId = randomUUID();
      const applicationId = randomUUID();
      const workerId = applicants[0]!.workerId;
      await owner.query(
        `insert into jobs (id, client_id, category_id, title, description, starts_at,
                           location, address, price_cents, currency, status)
         select $1, client_id, category_id, 'Dispute test job', description, now() - interval '1 day',
                location, address, price_cents, currency, 'open' from jobs where id = $2`,
        [disputeJobId, jobId],
      );
      await owner.query(
        'insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
        [applicationId, disputeJobId, workerId, applicants[0]!.offeringId],
      );
      const hired = await hire(applicationId);
      expect(hired.status).toBe(201);
      const id = hired.body.booking.id;
      disputeBookingId = id;
      await owner.query(
        `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
         values ($1, 'hold', 115000, 'ZAR', $2)`,
        [id, randomUUID()],
      );
      disputeFixtureFunded = true;
      await owner.query("update bookings set status = 'funded', funded_at = now() where id = $1", [
        id,
      ]);
      expect((await complete(id, 'mark-done')).body.booking.status).toBe('marked_done');

      const { port } = server.address() as AddressInfo;
      const reason = 'The delivered work differs from what we agreed.';
      const response = await fetch(`http://127.0.0.1:${port}/v1/bookings/${id}/dispute`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner',
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
        },
        body: JSON.stringify({ reason }),
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        dispute: { reason, raised_by: clientId, photos: [], status: 'open' },
      });
      expect((await read(`/${id}`, 'applicant')).body.booking).toMatchObject({
        status: 'disputed',
        dispute: { reason, raised_by: clientId, status: 'open' },
      });

      await owner.query('begin');
      try {
        await owner.query(
          "update bookings set auto_release_at = now() - interval '1 minute' where id = $1",
          [id],
        );
        await owner.query('select public.release_due_bookings()');
        expect((await owner.query('select status from bookings where id = $1', [id])).rows).toEqual(
          [{ status: 'disputed' }],
        );
        expect(
          (
            await owner.query(
              "select type from ledger_entries where booking_id = $1 and type in ('release', 'fee')",
              [id],
            )
          ).rows,
        ).toEqual([]);
        expect(
          (await owner.query('select booking_id from payouts where booking_id = $1', [id])).rows,
        ).toEqual([]);
      } finally {
        await owner.query('rollback');
      }
    });

    test.skipIf(!systemUrl).each(['confirm', 'scheduled release', 'retry then send', 'retry until failed'] as const)(
      '%s settles the ledger and handles the full payout after hire, funding and mark-done',
      async (path) => {
        const releaseJobId = randomUUID();
        const applicationId = randomUUID();
        await owner.query(
          `insert into jobs (id, client_id, category_id, title, description, starts_at,
                             location, address, price_cents, currency, status)
           select $1, client_id, category_id, 'Release test job', description, now() - interval '1 day',
                  location, address, price_cents, currency, 'open'
             from jobs where id = $2`,
          [releaseJobId, jobId],
        );
        await owner.query(
          'insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
          [applicationId, releaseJobId, applicants[0]!.workerId, applicants[0]!.offeringId],
        );
        const hired = await hire(applicationId);
        expect(hired.status).toBe(201);
        const id = hired.body.booking.id;
        const { port } = server.address() as AddressInfo;
        const origin = `http://127.0.0.1:${port}`;
        const event = JSON.stringify({
          id: randomUUID(), type: 'CHARGE_SUCCEEDED', reference: id,
          amount: { cents: 115000, currency: 'ZAR' },
        });
        const webhook = await fetch(`${origin}/v1/webhooks/payments`, {
          method: 'POST', headers: paymentProvider.signMessage(Buffer.from(event)), body: event,
        });
        expect(webhook.status).toBe(200);
        expect((await read(`/${id}`, 'owner')).body.booking.status).toBe('funded');
        expect((await complete(id, 'mark-done')).body.booking.status).toBe('marked_done');

        const releasePayout = vi.spyOn(paymentProvider, 'releasePayout');
        try {
          if (path === 'confirm') {
            const key = randomUUID();
            const confirm = (idempotencyKey = key) => fetch(`${origin}/v1/bookings/${id}/confirm`, {
              method: 'POST', headers: { Authorization: 'Bearer owner', 'Idempotency-Key': idempotencyKey },
            });
            for (const response of await Promise.all([confirm(), confirm()])) {
              expect(response.status).toBe(200);
              expect(await response.json()).toMatchObject({ booking: { id, status: 'completed', role: 'client' } });
            }
            expect((await confirm()).headers.get('idempotency-replayed')).toBe('true');
            const fresh = await confirm(randomUUID());
            expect(fresh.status).toBe(409);
            expect(await fresh.json()).toMatchObject({ error: { code: 'invalid_state' } });

            const profiles = new PostgresProfileRepository(db);
            const viewer = applicants[1]!.workerId;
            const clientReview = await bookings.submitReview(clientId, id, 5, 'Good work');
            expect(clientReview).toMatchObject({ stars: 5, visible: false });
            const workerId = applicants[0]!.workerId;
            expect((await bookings.find(workerId, id))?.booking.review?.theirs).toBeNull();
            expect((await profiles.findWorker(viewer, workerId))?.offerings[0]).toMatchObject({ rating_avg: null, recent_reviews: [] });
            expect((await bookings.find(clientId, id))?.booking.review?.mine).toEqual(clientReview);
            expect(await bookings.submitReview(workerId, id, 4, null)).toMatchObject({ stars: 4, visible: true });
            expect((await bookings.find(workerId, id))?.booking.review?.theirs).toMatchObject({ stars: 5, visible: true });
            expect((await profiles.findWorker(viewer, workerId))?.offerings[0]).toMatchObject({
              rating_avg: 5, recent_reviews: [{ stars: 5, comment: 'Good work' }],
            });

          } else {
            await owner.query('begin');
            try {
              await owner.query("update bookings set auto_release_at = now() - interval '1 minute' where id = $1", [id]);
              await owner.query('select public.release_due_bookings()');
              await owner.query('commit');
            } catch (error) {
              await owner.query('rollback');
              throw error;
            }
            // The live gate must leave the queued payout untouched unless enabled.
            const live = new PayoutDispatcher(systemDb!, paymentProvider, { mode: 'live' });
            await live.dispatch();
            expect(releasePayout).not.toHaveBeenCalled();
            expect((await owner.query(
              'select status, attempts from payouts where booking_id = $1', [id],
            )).rows).toEqual([{ status: 'pending', attempts: 0 }]);
            expect((await read(`/${id}`, 'applicant')).body.booking).toMatchObject({
              status: 'completed', payout_status: 'pending',
            });
            if (path === 'scheduled release') {
              // A lone review stays hidden until the window closes, then the hourly sweep publishes it.
              const profiles = new PostgresProfileRepository(db);
              const workerOffering = () => profiles.findWorker(clientId, applicants[0]!.workerId)
                .then((profile) => profile?.offerings.find((o) => o.category_id === categoryId));
              await bookings.submitReview(clientId, id, 4, 'Lone review');
              await owner.query('select public.close_review_windows()');
              expect((await workerOffering())?.recent_reviews.map((r) => r.comment)).not.toContain('Lone review');
              await owner.query("update bookings set review_window_ends_at = now() - interval '1 minute' where id = $1", [id]);
              await owner.query('select public.close_review_windows()');
              const published = await workerOffering();
              expect(published?.rating_avg).not.toBeNull();
              expect(published?.recent_reviews.find((r) => r.comment === 'Lone review')).toMatchObject({ stars: 4, comment: 'Lone review', created_at: expect.any(String) });
              expect(Object.keys(published!.recent_reviews[0]!).sort()).toEqual(['author_first_name', 'comment', 'created_at', 'stars']);
            }
            if (path === 'retry then send' || path === 'retry until failed') {
              const backoffSeconds = path === 'retry then send' ? [60] : [60, 120, 240, 480, 960, 1920, 3600];
              for (const [index, delay] of backoffSeconds.entries()) {
                releasePayout.mockRejectedValueOnce(new Error('Provider details must stay private'));
                await payouts!.dispatch(id);
                expect((await owner.query(
                  `select status, attempts, last_error,
                          extract(epoch from next_attempt_at - updated_at)::integer as backoff_seconds
                   from payouts where booking_id = $1`, [id],
                )).rows).toEqual([{
                  status: 'pending', attempts: index + 1, last_error: 'payout_provider_error', backoff_seconds: delay,
                }]);
                await payouts!.dispatch(id);
                expect(releasePayout).toHaveBeenCalledTimes(index + 1);
                await owner.query('update payouts set next_attempt_at = now() where booking_id = $1', [id]);
              }
              if (path === 'retry until failed') {
                releasePayout.mockRejectedValueOnce(new Error('Provider unavailable'));
              }
            }
            await payouts!.dispatch(id);
          }

          // A second sweep must leave the provider operation and ledger unchanged.
          await payouts!.dispatch(id);
          const expectedAttempts = path === 'retry until failed' ? 8 : path === 'retry then send' ? 2 : 1;
          const expectedStatus = path === 'retry until failed' ? 'failed' : 'sent';
          expect(releasePayout.mock.calls.filter(([request]) => request.reference === id)).toEqual(
            Array.from({ length: expectedAttempts }, () => [{
              destination: expect.any(String), amount: { cents: 100000, currency: 'ZAR' }, reference: id, idempotencyKey: `payout:${id}`,
            }]),
          );
          expect((await read(`/${id}`, 'applicant')).body.booking).toMatchObject({
            status: 'completed', payout_status: expectedStatus,
          });
          expect((await owner.query(
            'select type, amount_cents from ledger_entries where booking_id = $1 order by type::text', [id],
          )).rows).toEqual([
            { type: 'fee', amount_cents: '15000' },
            { type: 'hold', amount_cents: '115000' },
            { type: 'release', amount_cents: '100000' },
          ]);
          expect((await owner.query(
            'select status, attempts, provider_operation_id, last_error from payouts where booking_id = $1', [id],
          )).rows).toEqual([{
            status: expectedStatus,
            attempts: expectedAttempts,
            provider_operation_id: expectedStatus === 'sent' ? expect.stringMatching(/^payout-\d+$/) : null,
            last_error: expectedStatus === 'failed' ? 'payout_provider_error' : null,
          }]);
        } finally {
          releasePayout.mockRestore();
        }
      },
    );
  },
);

describe.skipIf(!hasTestDatabase)('the address and the contact on a booking, under row-level security', () => {
  test('the worker reads it while a paid booking runs, the client once it is paid', async () => {
    // One connection in an outer transaction, rolled back at the end: the ledger is append-only.
    const { client, db } = testDatabase();
    const repo = new PostgresBookingRepository(db);
    const [clientId, workerId, categoryId, jobId, offeringId, applicationId, id] = [
      randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(),
    ] as const;
    await client.connect();
    try {
      await client.query('begin');
      await client.query(
        `insert into users (id, phone, first_name, surname, date_of_birth, is_client, is_worker)
         values ($1::uuid, 'test:' || $1::text, 'Cleo', 'Fixture', '1990-01-01', true, false),
                ($2::uuid, 'test:' || $2::text, 'Wade', 'Fixture', '1990-01-01', false, true)`, [clientId, workerId],
      );
      await client.query('insert into categories (id, name) values ($1::uuid, $1::uuid::text)', [categoryId]);
      await client.query(
        `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
         values ($1, $2, $3, 'Address test job', 'Fixture', now() + interval '1 day',
                 'SRID=4326;POINT(18.4172 -33.9178)', '1 Fixture Street', 100000, 'open')`, [jobId, clientId, categoryId],
      );
      await client.query(
        "insert into offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')",
        [offeringId, workerId, categoryId],
      );
      await client.query('insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
        [applicationId, jobId, workerId, offeringId]);
      await client.query(
        `insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
         select $1, j.id, $3, j.client_id, $4, j.price_cents, 15000, j.currency, j.starts_at from jobs j where j.id = $2`,
        [id, jobId, applicationId, workerId],
      );
      await client.query(
        `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
         values ($1, 'hold', 115000, 'ZAR', $2)`, [id, randomUUID()],
      );

      const addresses = async () => [
        (await repo.find(workerId, id))?.booking.job.address, (await repo.find(clientId, id))?.booking.job.address,
      ];
      const contacts = async () => [
        (await repo.find(workerId, id))?.booking.contact, (await repo.find(clientId, id))?.booking.contact,
      ];
      const shared = [
        { first_name: 'Cleo', phone: `test:${clientId}` }, { first_name: 'Wade', phone: `test:${workerId}` },
      ];
      const set = (status: string, paid: boolean) => client.query(
        'update bookings set status = $2, funded_at = case when $3 then now() end where id = $1', [id, status, paid],
      );
      const address = '1 Fixture Street';
      expect(await addresses()).toEqual([null, null]); // awaiting_payment
      expect(await contacts()).toEqual([null, null]);
      for (const status of ['funded', 'marked_done', 'disputed']) {
        await set(status, true);
        expect([status, ...await addresses()]).toEqual([status, address, address]);
        expect([status, ...await contacts()]).toEqual([status, ...shared]);
        await client.query('update bookings set funded_at = null where id = $1', [id]);
        expect([status, ...await addresses()]).toEqual([status, null, null]);
        expect([status, ...await contacts()]).toEqual([status, null, null]);
        await client.query('update bookings set funded_at = now() where id = $1', [id]);
      }
      // A booking cannot leave a final status, so each one is undone. It settles only with the ledger to match.
      for (const [status, worker, payer, entries] of [
        ['completed', null, address, [['release', 100000], ['fee', 15000]]],
        ['cancelled', null, null, [['refund', 115000]]],
        ['refunded', null, null, [['refund', 115000]]],
      ] as const) {
        await client.query('savepoint settled');
        for (const [type, cents] of entries) {
          await client.query(
            `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
             values ($1, $2, $3, 'ZAR', $4)`, [id, type, cents, randomUUID()],
          );
        }
        await set(status, true);
        expect([status, ...await addresses()]).toEqual([status, worker, payer]);
        expect([status, ...await contacts()]).toEqual([status, ...(status === 'completed' ? shared : [null, null])]);
        await client.query('rollback to savepoint settled');
      }
    } finally {
      await client.end();
    }
  });
});

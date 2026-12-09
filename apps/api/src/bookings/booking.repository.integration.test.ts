import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import type { HireApplicationResponse } from '@jeeker/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createDb } from '../db';
import { createApiServer } from '../server';
import { PostgresBookingRepository } from './booking.repository.postgres';

interface Body {
  booking: HireApplicationResponse['booking'];
  error: { code: string };
}

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;

describe.skipIf(!url || !appUrl)(
  'PostgresBookingRepository (jeeker_app, row-level security on)',
  () => {
    const owner = new Client({ connectionString: url });
    const db = createDb(appUrl!);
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
    const server = createApiServer({ auth, users, bookings, paymentProvider });
    let fixtureCommitted = false;
    let readFixtureFunded = false;

    beforeAll(async () => {
      await owner.connect();
      await owner.query('begin');
      try {
        await owner.query(
          `insert into users (id, phone, first_name, surname, date_of_birth, is_client)
           values ($1, $2, 'Cleo', 'Private', '1990-01-01', true)`,
          [clientId, `test:${clientId}`],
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
            `insert into users (id, phone, first_name, surname, date_of_birth, is_client, is_worker)
             values ($1, $2, 'Wade', 'Private', '1990-01-01', true, true)`,
            [workerId, `test:${workerId}`],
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
                  starts_at + interval '1 day', location, '1 Fixture Street', 'Claremont',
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
          const jobIds = readFixtureFunded ? [jobId] : [jobId, readJobId];
          await owner.query('delete from bookings where job_id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from applications where job_id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from jobs where id = any($1::uuid[])', [jobIds]);
          // Keep the funded fixture and its dependencies with its append-only ledger entry.
          if (!readFixtureFunded) {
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
        await Promise.all([owner.end(), db.end()]);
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
        body: (await response.json()) as Body & { bookings: { id: string }[] },
      };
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
      const id = results.find(({ status }) => status === 201)?.body.booking.id;
      const result = await db.asUser(clientId, (tx) =>
        tx.query(
          `select b.id, b.status, b.expires_at, a.status as application_status
       from public.bookings b join public.applications a on a.id = b.application_id
       where b.job_id = $1`,
          [jobId],
        ),
      );
      expect(result.rows).toEqual([
        {
          id,
          status: 'awaiting_payment',
          expires_at: null,
          application_status: 'pending',
        },
      ]);
      expect(rowsAtCheckout).toEqual([{ status: 'awaiting_payment' }]);
      expect(checkout).toHaveBeenCalledExactlyOnceWith({
        reference: id,
        amount: { cents: 115000, currency: 'ZAR' },
        idempotencyKey: `checkout:${id}`,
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

    test('booking reads respect row security and reveal a funded job address to its worker', async () => {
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
      const { fee_cents, total_cents, ...booking } = hired.body.booking;
      const clientAmounts = { fee_cents, total_cents };
      const workerDetail = { role: 'worker', other_party: { id: clientId, first_name: 'Cleo' } };
      const clientDetail = { role: 'client', other_party: { id: workerId, first_name: 'Wade' } };
      for (const [token, detail] of [
        ['owner', clientDetail],
        ['applicant', workerDetail],
      ] as const) {
        const unpaid = await read(path, token);
        expect(unpaid.status).toBe(200);
        expect(unpaid.body).toEqual({
          booking: { ...booking, ...(token === 'owner' && clientAmounts), ...detail, job: { ...job, address: null } },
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
        await owner.query("update bookings set status = 'funded', funded_at = now() where id = $1", [
          id,
        ]);
        await owner.query('commit');
        readFixtureFunded = true;
      } catch (error) {
        await owner.query('rollback');
        throw error;
      }

      const funded = await read(path, 'applicant');
      expect(funded.status).toBe(200);
      expect(funded.body).toEqual({
        booking: {
          ...booking,
          ...workerDetail,
          status: 'funded',
          funded_at: expect.any(String),
          job: { ...job, address: '1 Fixture Street' },
        },
      });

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
        expect(list.body.bookings[0]).toEqual({
          ...expectedListItem,
          ...(role === 'client' && clientAmounts),
          role,
          other_party: { first_name: firstName },
        });
      }
      const unrelated = await read('', 'other');
      expect(unrelated.status).toBe(200);
      expect(unrelated.body.bookings.map((row) => row.id)).not.toContain(id);
    });
  },
);

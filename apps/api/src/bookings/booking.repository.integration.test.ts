import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createDb } from '../db';
import { createApiServer } from '../server';
import { PostgresBookingRepository } from './booking.repository.postgres';

interface Body {
  booking: { id: string };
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

    beforeAll(async () => {
      await owner.connect();
      await owner.query('begin');
      try {
        await owner.query('insert into users (id, phone, is_client) values ($1, $2, true)', [
          clientId,
          `test:${clientId}`,
        ]);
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
            'insert into users (id, phone, is_client, is_worker) values ($1, $2, true, true)',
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
             address, price_cents, currency, status, workers_needed
           )
           select $1, client_id, category_id, title, description, starts_at, location,
                  address, price_cents, currency, status, workers_needed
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
          const jobIds = [jobId, readJobId];
          await owner.query('delete from bookings where job_id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from applications where job_id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from jobs where id = any($1::uuid[])', [jobIds]);
          await owner.query('delete from offerings where category_id = $1', [categoryId]);
          await owner.query('delete from categories where id = $1', [categoryId]);
          await owner.query('delete from users where id = any($1::uuid[])', [
            [clientId, ...applicants.map(({ workerId }) => workerId)],
          ]);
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

    test('FR-14 booking reads apply row security for the client, worker and other applicant', async () => {
      const hired = await hire(readApplicationId);
      expect(hired.status).toBe(201);
      const id = hired.body.booking.id;
      const workerId = applicants[0]!.workerId;
      const expected = { booking: hired.body.booking, clientId, workerId };
      expect(await bookings.find(clientId, id)).toEqual(expected);
      expect(await bookings.find(workerId, id)).toEqual(expected);
      expect(await bookings.find(applicants[1]!.workerId, id)).toBeNull();
    });
  },
);

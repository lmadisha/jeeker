import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import type { PaymentReceiptResponse, PaymentsResponse } from '@jeeker/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { PostgresBookingRepository } from '../bookings/booking.repository.postgres';
import { createDb, createSystemDb } from '../db';
import { createApiServer } from '../server';
import { PostgresPaymentRepository } from './payment.repository.postgres';

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !appUrl || !systemUrl)('payments and receipts (jeeker_app, row-level security on)', () => {
  const owner = new Client({ connectionString: url });
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(appUrl!, systemDb);
  const clientId = randomUUID();
  const otherClientId = randomUUID();
  const workerId = randomUUID();
  const categoryId = randomUUID();
  const jobId = randomUUID();
  const offeringId = randomUUID();
  const applicationId = randomUUID();
  const account = (id: string, types: ('client' | 'worker')[]) => ({
    id, types, idVerified: true, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: true,
  });
  const paymentProvider = new FakePaymentProvider('test-only-secret');
  const server = createApiServer({
    auth: new FakeAuthAdapter({ client: clientId, other: otherClientId, worker: workerId }),
    users: new InMemoryUserRepository([
      account(clientId, ['client']), account(otherClientId, ['client']), account(workerId, ['client', 'worker']),
    ]),
    bookings: new PostgresBookingRepository(db),
    payments: new PostgresPaymentRepository(db),
    paymentProvider,
    systemDb,
  });
  let origin = '';

  const get = async (path: string, token: string) => {
    const response = await fetch(`${origin}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    return { status: response.status, json: (await response.json()) as never };
  };

  beforeAll(async () => {
    await owner.connect();
    for (const [id, first, isWorker] of [[clientId, 'Cleo', false], [otherClientId, 'Olga', false], [workerId, 'Wade', true]] as const) {
      await owner.query(
        `insert into users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, id_verified, email, email_verified_at)
         values ($1, $2, $3, 'Private', '1990-01-01', true, $4, true, $1::uuid::text || '@example.net', now())`,
        [id, `test:${id}`, first, isWorker],
      );
    }
    await owner.query('insert into categories (id, name) values ($1, $2)', [categoryId, `Payments test ${categoryId}`]);
    await owner.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address,
                         price_cents, currency, status, workers_needed)
       values ($1, $2, $3, 'Payments test job', 'Fixture', now() + interval '1 day',
               'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 100000, 'ZAR', 'open', 1)`,
      [jobId, clientId, categoryId],
    );
    await owner.query(
      `insert into offerings (id, worker_id, category_id, base_location)
       values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
      [offeringId, workerId, categoryId],
    );
    await owner.query('insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)', [
      applicationId, jobId, workerId, offeringId,
    ]);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    // The funded booking and its ledger rows stay: the ledger is append-only.
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    await Promise.all([owner.end(), db.end(), systemDb.end()]);
  });

  test('a funded booking shows as a charge and its receipt opens; another client sees nothing', async () => {
    const hire = await fetch(`${origin}/v1/applications/${applicationId}/hire`, {
      method: 'POST', headers: { Authorization: 'Bearer client', 'Idempotency-Key': randomUUID() },
    });
    expect(hire.status).toBe(201);
    const bookingId = ((await hire.json()) as { booking: { id: string } }).booking.id;

    expect((await get('/v1/me/payments', 'client')).json).toEqual({ payments: [] });

    const event = JSON.stringify({
      id: randomUUID(), type: 'CHARGE_SUCCEEDED', reference: bookingId, amount: { cents: 115000, currency: 'ZAR' },
    });
    const webhook = await fetch(`${origin}/v1/webhooks/payments`, {
      method: 'POST', headers: paymentProvider.signMessage(Buffer.from(event)), body: event,
    });
    expect(webhook.status).toBe(200);

    const list = (await get('/v1/me/payments', 'client')).json as PaymentsResponse;
    expect(list.payments).toHaveLength(1);
    const [charge] = list.payments;
    expect(charge).toMatchObject({
      kind: 'charge', bookingId, jobTitle: 'Payments test job', workerFirstName: 'Wade', amountCents: 115000, currency: 'ZAR',
    });

    const receipt = await get(`/v1/me/payments/${charge!.id}/receipt`, 'client');
    expect(receipt.status).toBe(200);
    expect((receipt.json as PaymentReceiptResponse).receipt).toMatchObject({
      kind: 'charge', bookingId, amountCents: 115000, serviceFeeCents: 15000,
      receiptNumber: `JK-${charge!.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    });

    expect((await get('/v1/me/payments', 'other')).json).toEqual({ payments: [] });
    expect((await get(`/v1/me/payments/${charge!.id}/receipt`, 'other')).status).toBe(404);
    // The worker is not the client: the charge is not theirs to list.
    expect((await get('/v1/me/payments', 'worker')).json).toEqual({ payments: [] });
    expect((await get(`/v1/me/payments/${charge!.id}/receipt`, 'worker')).status).toBe(404);
  });
});

import { randomUUID } from 'node:crypto';

import { FakePaymentProvider } from '@jeeker/payments/testing';

import { InMemoryUserRepository } from './accounts/user.repository.fake';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { FakeAuthAdapter } from './adapters/auth.fake';
import { FakeStorageAdapter } from './adapters/storage.fake';
import { configuredStorage } from './adapters/storage.gcs';
import { PostgresBookingRepository } from './bookings/booking.repository.postgres';
import { InMemoryJobRepository } from './jobs/job.repository.fake';
import { PostgresJobRepository } from './jobs/job.repository.postgres';
import { createDb, createSystemDb } from './db';
import { createApiServer } from './server';

// Local development entry. Wires the fakes. The bundled entry (index.ts) must never import this file.
const port = Number(process.env.PORT ?? 3001);
const { DATABASE_URL } = process.env;
const pin = process.env.DEV_SIGN_IN_PIN ?? '123456';

// Postgres when DATABASE_URL is set (the jeeker_app role), else the in-memory fakes.
const db = DATABASE_URL ? createDb(DATABASE_URL) : undefined;
const systemDb = process.env.SYSTEM_DATABASE_URL
  ? createSystemDb(process.env.SYSTEM_DATABASE_URL)
  : undefined;

const fakeUsers = new InMemoryUserRepository([]);

createApiServer({
  systemDb,
  auth: new FakeAuthAdapter({}, { pin }),
  storage: configuredStorage() ?? new FakeStorageAdapter(),
  users: db ? new PostgresUserRepository(db) : fakeUsers,
  jobs: db
    ? new PostgresJobRepository(db)
    : new InMemoryJobRepository(
        [{ id: '00000000-0000-4000-8000-000000000001', name: 'Event setup', needs_review: false }],
        undefined,
        fakeUsers,
      ),
  bookings: db && new PostgresBookingRepository(db),
  // Set DEV_PAYMENT_WEBHOOK_SECRET to sign local test webhooks; otherwise a random secret.
  paymentProvider: new FakePaymentProvider(process.env.DEV_PAYMENT_WEBHOOK_SECRET ?? randomUUID()),
  allowedOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
}).listen(port);
console.log(`Dev API on :${port} with fake sign-in. PIN: ${pin}`);

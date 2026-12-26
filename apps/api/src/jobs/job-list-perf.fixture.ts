import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { createApiServer } from '../server';
import { InMemoryJobRepository } from './job.repository.fake';

const category = { id: '00000000-0000-4000-8000-000000000001', name: 'Event setup', needs_review: false };
const location = { lat: -33.92, lng: 18.42 };
const worker = '+27000000001';
const client = '+27000000002';
const port = Number(process.env.PORT ?? 4101);

async function start() {
  const users = new InMemoryUserRepository([worker, client].map((id) => ({
    id, types: [id === worker ? 'worker' : 'client'], idVerified: true, hasPayoutAccount: false,
    adminLevel: null, suspended: false, detailsComplete: true, firstName: 'Demo',
    // Without an email address an account counts as unfinished and gets no menu.
    email: `${id === worker ? 'worker' : 'client'}@example.test`, emailVerified: true,
  })));
  const offerings = new InMemoryOfferingRepository([category]);
  await offerings.save(worker, category.id, {
    rate_cents: null, currency: 'ZAR', base_location: location, max_distance_km: 25,
    availability: { days: [] },
  });
  const jobs = new InMemoryJobRepository([category], Date.now, users, offerings.offerings);
  const description = 'This sample shift helps the event team set up a community hall. '.repeat(32).slice(0, 2000);
  for (let number = 1; number <= 24; number++) {
    await jobs.create(client, {
      category_id: category.id, title: `Benchmark event shift ${number}`, description, location,
      starts_at: new Date(Date.now() + (number + 1) * 24 * 60 * 60 * 1000).toISOString(),
      address: 'Example hall', area: 'Cape Town', price_cents: 25_000, currency: 'ZAR',
      workers_needed: 2, status: 'open',
    });
  }
  createApiServer({
    users, jobs, offerings, storage: new FakeStorageAdapter(), auth: new FakeAuthAdapter({
      'benchmark-worker': worker, 'benchmark-client': client,
    }),
    allowedOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3101',
  }).listen(port, '127.0.0.1', () => console.log(`Job list fixture API listening on ${port}`));
}

void start();

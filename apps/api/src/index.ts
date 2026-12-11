import { createDb, createSystemDb } from './db';
import { configuredStorage } from './adapters/storage.gcs';
import { PostgresChatRepository } from './chat/chat.repository.postgres';
import { configuredPush } from './adapters/push.expo';
import { PostgresDeviceRepository } from './devices/device.repository.postgres';
import { PostgresBookingRepository } from './bookings/booking.repository.postgres';
import { PostgresJobRepository } from './jobs/job.repository.postgres';
import { PostgresProfileRepository } from './profiles/profile.repository.postgres';
import { PostgresOfferingRepository } from './offerings/offering.repository.postgres';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { createApiServer } from './server';

const port = Number(process.env.PORT ?? 3001);
const { DATABASE_URL } = process.env;

// Sign-in stays unconfigured (503) until a provider is chosen (#61).
const db = DATABASE_URL ? createDb(DATABASE_URL) : undefined;
const systemDb = process.env.SYSTEM_DATABASE_URL
  ? createSystemDb(process.env.SYSTEM_DATABASE_URL)
  : undefined;
createApiServer({
  systemDb,
  payoutListenUrl: process.env.SYSTEM_DATABASE_URL,
  allowedOrigin: process.env.WEB_ORIGIN,
  appReturnUrl: process.env.APP_RETURN_URL,
  storage: configuredStorage(),
  push: configuredPush(),
  devices: db && new PostgresDeviceRepository(db),
  users: db && new PostgresUserRepository(db),
  jobs: db && new PostgresJobRepository(db),
  profiles: db && new PostgresProfileRepository(db),
  offerings: db && new PostgresOfferingRepository(db),
  bookings: db && new PostgresBookingRepository(db),
  chats: db && new PostgresChatRepository(db),
}).listen(port);

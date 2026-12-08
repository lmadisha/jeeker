import { InMemoryUserRepository } from './accounts/user.repository.fake';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { FakeAuthAdapter } from './adapters/auth.fake';
import { createDb } from './db';
import { createApiServer } from './server';

// Local development entry. Wires the fakes. The bundled entry (index.ts) must never import this file.
const port = Number(process.env.PORT ?? 3001);
const { DATABASE_URL } = process.env;
const pin = process.env.DEV_SIGN_IN_PIN ?? '123456';

createApiServer({
  auth: new FakeAuthAdapter({}, { pin }),
  // Postgres when DATABASE_URL is set (the jeeker_app role), else the in-memory fake.
  users: DATABASE_URL ? new PostgresUserRepository(createDb(DATABASE_URL)) : new InMemoryUserRepository([]),
  allowedOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
}).listen(port);
console.log(`Dev API on :${port} with fake sign-in. PIN: ${pin}`);

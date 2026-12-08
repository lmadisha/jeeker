import { createDb } from './db';
import { PostgresJobRepository } from './jobs/job.repository.postgres';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { createApiServer } from './server';

const port = Number(process.env.PORT ?? 3001);
const { DATABASE_URL } = process.env;

// Sign-in stays unconfigured (503) until a provider is chosen (#61).
const db = DATABASE_URL ? createDb(DATABASE_URL) : undefined;
createApiServer({
  users: db && new PostgresUserRepository(db),
  jobs: db && new PostgresJobRepository(db),
}).listen(port);

import { createDb } from './db';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { createApiServer } from './server';

const port = Number(process.env.PORT ?? 3001);
const { DATABASE_URL } = process.env;

// Sign-in stays unconfigured (503) until a provider is chosen (#61).
createApiServer({ users: DATABASE_URL ? new PostgresUserRepository(createDb(DATABASE_URL)) : undefined }).listen(port);

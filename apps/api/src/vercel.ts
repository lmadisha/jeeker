import { createDb } from './db';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { createApiHandler } from './server';

const { DATABASE_URL } = process.env;

// Vercel Node function entry. Never read `request.body` here or in the handler:
// Vercel parses it lazily, and the payment webhook needs the raw stream.
// Sign-in stays unconfigured (503) until a provider is chosen (#61).
export default createApiHandler({ users: DATABASE_URL ? new PostgresUserRepository(createDb(DATABASE_URL)) : undefined });

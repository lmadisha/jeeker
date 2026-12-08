import { FakeAuthAdapter } from './adapters/auth.fake';
import { InMemoryUserRepository } from './repositories/users.fake';
import { createApiServer } from './server';

// Local development entry. Wires the fakes. The bundled entry (index.ts) must never import this file.
const port = Number(process.env.PORT ?? 3001);
const pin = process.env.DEV_SIGN_IN_PIN ?? '123456';

createApiServer({
  auth: new FakeAuthAdapter({}, { pin }),
  users: new InMemoryUserRepository([]),
  allowedOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
}).listen(port);
console.log(`Dev API on :${port} with fake sign-in. PIN: ${pin}`);

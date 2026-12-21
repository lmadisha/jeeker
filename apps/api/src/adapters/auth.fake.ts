import type { AuthAdapter } from './auth';

/** Fake for tests and local development. Never imported by the production entry (index.ts, vercel.ts). */
export class FakeAuthAdapter implements AuthAdapter {
  constructor(private readonly tokens: Record<string, string> = {}) {}

  async fixturePhone(token: string) {
    return Object.hasOwn(this.tokens, token) ? this.tokens[token]! : null;
  }
}

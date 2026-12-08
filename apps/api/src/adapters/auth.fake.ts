import type { AuthAdapter } from './auth';

/** Test fake. Imported by tests only, never by the server entry. */
export class FakeAuthAdapter implements AuthAdapter {
  constructor(private readonly tokens: Record<string, string>) {}

  async authenticate(token: string) {
    return this.tokens[token] ?? null;
  }
}

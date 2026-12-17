import type { AuthAdapter } from './auth';

/** Fake for tests and local development. Never imported by the production entry (index.ts, vercel.ts). */
export class FakeAuthAdapter implements AuthAdapter {
  /** `tokens` maps ready-made tokens to phones. `pin` is the one PIN that verifies, from config. */
  constructor(
    private readonly tokens: Record<string, string> = {},
    private readonly options: { pin?: string } = {},
  ) {}

  async fixturePhone(token: string) {
    return Object.hasOwn(this.tokens, token) ? this.tokens[token]! : null;
  }

  async requestPin() {
    // Nothing to send: the PIN is fixed.
  }

  async requestEmailPin() {
    await this.requestPin();
  }

  async verifyEmailPin(email: string, pin: string) {
    return this.verifyPin(email, pin);
  }

  async verifyPin(_phone: string, pin: string) {
    return this.options.pin !== undefined && pin === this.options.pin;
  }
}

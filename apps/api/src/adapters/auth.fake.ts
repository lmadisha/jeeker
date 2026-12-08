import { randomBytes, randomUUID } from 'node:crypto';

import type { AuthAdapter } from './auth';

/** Fake for tests and local development. Never imported by the production entry (index.ts, vercel.ts). */
export class FakeAuthAdapter implements AuthAdapter {
  private readonly providerIds = new Map<string, string>();

  /** `tokens` maps ready-made tokens to user ids. `pin` is the one PIN that verifies, from config. */
  constructor(
    private readonly tokens: Record<string, string> = {},
    private readonly options: { pin?: string } = {},
  ) {}

  async authenticate(token: string) {
    return this.tokens[token] ?? null;
  }

  async requestPin() {
    // Nothing to send: the PIN is fixed.
  }

  async verifyPin(phone: string, pin: string) {
    if (this.options.pin === undefined || pin !== this.options.pin) return null;
    let providerUserId = this.providerIds.get(phone);
    if (!providerUserId) this.providerIds.set(phone, (providerUserId = `fake-${randomUUID()}`));
    const token = randomBytes(24).toString('hex');
    this.tokens[token] = providerUserId;
    return { providerUserId, token };
  }
}

import type { PayoutAccountRepository } from './payout-account.repository';

/** Fake for tests and local development. Holds only the provider's token. */
export class InMemoryPayoutAccountRepository implements PayoutAccountRepository {
  readonly tokens = new Map<string, string>();
  private readonly updated = new Map<string, string>();

  async save(userId: string, token: string) {
    const updatedAt = new Date().toISOString();
    this.tokens.set(userId, token);
    this.updated.set(userId, updatedAt);
    return { updatedAt };
  }

  async find(userId: string) {
    const updatedAt = this.updated.get(userId);
    return updatedAt ? { updatedAt } : null;
  }
}

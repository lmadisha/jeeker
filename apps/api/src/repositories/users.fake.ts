import type { UserType } from '@jeeker/shared';

import type { UserAccount, UserDetails, UserRepository } from './users';

/** Fake for tests and local development. Never imported by the production entry. */
export class InMemoryUserRepository implements UserRepository {
  /** Personal data stays out of UserAccount; kept here so tests can check what was saved. */
  readonly details = new Map<string, UserDetails>();

  constructor(private readonly users: UserAccount[]) {}

  async findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null;
  }

  async updateTypes(id: string, types: UserType[]) {
    const user = await this.findById(id);
    if (user) user.types = [...types];
    return user;
  }

  async updateDetails(id: string, details: UserDetails) {
    const user = await this.findById(id);
    if (user) {
      this.details.set(id, details);
      user.detailsComplete = true;
    }
    return user;
  }

  /** The fake uses the provider id as the account id. The Postgres version maps it through a column. */
  async findOrCreateByProvider(providerUserId: string) {
    let user = await this.findById(providerUserId);
    if (!user) {
      user = { id: providerUserId, types: [], idVerified: false, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: false };
      this.users.push(user);
    }
    return user;
  }

  count() {
    return this.users.length;
  }
}

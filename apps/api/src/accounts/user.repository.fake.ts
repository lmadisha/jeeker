import type { UserType } from '@jeeker/shared';

import type { UserAccount, UserDetails, UserRepository } from './user.repository';

/** Fake for tests and local development. Never imported by the production entry. */
export class InMemoryUserRepository implements UserRepository {
  /** Full details are kept here so tests can check what was saved. */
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
    if (!user) return null;
    const saved = this.details.get(id);
    if (saved && saved.dateOfBirth !== details.dateOfBirth) return 'dob_locked' as const;
    this.details.set(id, details);
    user.detailsComplete = true;
    user.firstName = details.firstName;
    return user;
  }

  async updatePhotoPath(id: string, path: string) {
    const user = await this.findById(id);
    if (!user) return false;
    user.photoPath = path;
    return true;
  }

  /** The fake uses the phone as the account id. The Postgres version looks it up in users.phone. */
  findByPhone(phone: string) {
    return this.findById(phone);
  }

  async findOrCreateByPhone(phone: string) {
    let user = await this.findById(phone);
    if (!user) {
      user = { id: phone, types: [], idVerified: false, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: false };
      this.users.push(user);
    }
    return user;
  }

  count() {
    return this.users.length;
  }
}

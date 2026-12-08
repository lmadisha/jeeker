import type { UserAccount, UserRepository } from './users';

/** Test fake. Imported by tests only, never by the server entry. */
export class InMemoryUserRepository implements UserRepository {
  constructor(private readonly users: UserAccount[]) {}

  async findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null;
  }
}

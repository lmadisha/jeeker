import { getLevel, maskPhone, USER_SEARCH_LIMIT, type AdminUserDetail, type AdminUserSummary } from '@jeeker/shared';

import type { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { FakeAuditRow } from '../admin-audit/audit.repository.fake';
import type { AdminUserRepository, SuspendOutcome, UserSearch } from './user-admin.repository';

/** What the account fake does not hold: the fields only staff see. */
export interface FakeUserProfile {
  phone: string;
  surname?: string;
  createdAt?: string;
  suspendedAt?: string;
  history?: Partial<AdminUserDetail['history']>;
}

/** Fake for tests and local development. Suspending flips the account fake, so a suspended user is refused for real. */
export class InMemoryAdminUserRepository implements AdminUserRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(
    private readonly users: InMemoryUserRepository,
    private readonly profiles: Record<string, FakeUserProfile> = {},
  ) {}

  private summary(id: string): AdminUserSummary | null {
    const user = this.users.users.find((candidate) => candidate.id === id);
    if (!user) return null;
    const profile = this.profiles[id];
    return {
      id,
      firstName: user.firstName ?? null,
      lastInitial: profile?.surname ? [...profile.surname][0]!.toUpperCase() : null,
      maskedPhone: maskPhone(profile?.phone ?? '+27820000000'),
      roles: [...user.types],
      adminLevel: user.adminLevel,
      suspended: user.suspended,
    };
  }

  async search(_actorId: string, query: UserSearch) {
    const matches = this.users.users.filter((user) => {
      const profile = this.profiles[user.id];
      if ('phone' in query) return profile?.phone === query.phone;
      const prefix = query.prefix.toLowerCase();
      return [user.firstName, profile?.surname].some((name) => name?.toLowerCase().startsWith(prefix));
    });
    return matches.slice(0, USER_SEARCH_LIMIT).map((user) => this.summary(user.id)!);
  }

  async get(_actorId: string, id: string): Promise<AdminUserDetail | null> {
    const base = this.summary(id);
    const user = this.users.users.find((candidate) => candidate.id === id);
    if (!base || !user) return null;
    const profile = this.profiles[id];
    return {
      ...base,
      userLevel: getLevel(user),
      idVerified: user.idVerified,
      suspendedAt: user.suspended ? (profile?.suspendedAt ?? null) : null,
      createdAt: profile?.createdAt ?? '2026-01-01T00:00:00.000Z',
      history: {
        jobsPosted: 0, bookingsAsClient: 0, bookingsAsWorker: 0, completedBookings: 0, openDisputes: 0,
        reportsAgainst: 0, ...profile?.history,
      },
    };
  }

  async setSuspended(actorId: string, targetId: string, suspend: boolean, reason?: string): Promise<SuspendOutcome> {
    const actor = await this.users.findById(actorId);
    if (!actor || actor.suspended || !(actor.adminLevel === 'moderator' || actor.adminLevel === 'super_admin')) {
      return 'forbidden';
    }
    if (actorId === targetId) return 'own_row';
    const target = await this.users.findById(targetId);
    if (!target) return 'not_found';
    if (target.adminLevel && actor.adminLevel !== 'super_admin') return 'staff_target';
    if (target.suspended === suspend) return 'ok';
    target.suspended = suspend;
    this.profiles[targetId] = {
      ...(this.profiles[targetId] ?? { phone: '+27820000000' }),
      suspendedAt: suspend ? new Date().toISOString() : undefined,
    };
    this.audit.push({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      actorId,
      action: suspend ? 'user.suspend' : 'user.restore',
      targetType: 'user',
      targetId,
      details: reason ? { reason } : {},
    });
    return 'ok';
  }
}

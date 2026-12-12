import type { AdminLevel, AuditLogItem, StaffMember } from '@jeeker/shared';

import type { InMemoryUserRepository } from '../accounts/user.repository.fake';
import {
  auditDetails,
  encodeCursor,
  type AdminAuditRepository,
  type AdminLevelOutcome,
  type AuditLogQuery,
} from './audit.repository';

export interface FakeAuditRow {
  id: string;
  createdAt: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  details: object;
}
export interface FakeMoneyRow {
  id: string;
  createdAt: string;
  type: 'hold' | 'release' | 'fee' | 'refund';
  amountCents: number;
  currency: string;
  bookingId: string;
}

/** Reads the audit arrays of the other fakes, the way the real log sees every table's writes. */
export class InMemoryAdminAuditRepository implements AdminAuditRepository {
  /** Entries for admin level changes, in the same shape as the other fakes' `audit`. */
  readonly audit: FakeAuditRow[] = [];

  constructor(
    private readonly users: InMemoryUserRepository,
    private readonly sources: { audit: () => FakeAuditRow[]; money?: () => FakeMoneyRow[] },
  ) {}

  async listLog(_actorId: string, { cursor, targetType, limit }: AuditLogQuery) {
    const all: AuditLogItem[] = [];
    for (const row of [...this.audit, ...this.sources.audit()]) {
      const actor = await this.users.findById(row.actorId);
      all.push({
        kind: 'admin',
        id: row.id,
        action: row.action,
        actorFirstName: actor?.firstName ?? null,
        targetType: row.targetType,
        targetId: row.targetId,
        details: auditDetails(row.details),
        createdAt: row.createdAt,
      });
    }
    for (const row of this.sources.money?.() ?? []) all.push({ kind: 'money', ...row });
    const rows = all
      .filter(
        (row) => !targetType || (row.kind === 'money' ? 'booking' : row.targetType) === targetType,
      )
      .filter(
        (row) =>
          !cursor ||
          row.createdAt < cursor.createdAt ||
          (row.createdAt === cursor.createdAt && row.id < cursor.id),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      entries: page,
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt, id: last.id })
          : null,
    };
  }

  async listStaff() {
    return this.users.users
      .filter((user) => user.adminLevel)
      .map((user): StaffMember => ({
        id: user.id,
        firstName: user.firstName ?? null,
        level: user.adminLevel!,
      }));
  }

  async setLevel(
    actorId: string,
    targetId: string,
    level: AdminLevel | null,
  ): Promise<AdminLevelOutcome> {
    const actor = await this.users.findById(actorId);
    if (actor?.adminLevel !== 'super_admin' || actor.suspended) return 'forbidden';
    if (actorId === targetId) return 'own_row';
    const target = await this.users.findById(targetId);
    if (!target) return 'not_found';
    if (target.types.length) return 'not_staff_account';
    if (target.adminLevel === level) return 'ok';
    this.audit.push({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      actorId,
      action: 'admin_level.set',
      targetType: 'user',
      targetId,
      details: { from: target.adminLevel, to: level },
    });
    target.adminLevel = level;
    return 'ok';
  }
}

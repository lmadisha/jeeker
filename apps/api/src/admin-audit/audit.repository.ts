import type { AdminLevel, AuditLogResponse, StaffMember } from '@jeeker/shared';

export type AdminLevelOutcome = 'ok' | 'not_found' | 'own_row' | 'not_staff_account' | 'forbidden';

export interface AuditCursor {
  createdAt: string;
  id: string;
}

export interface AuditLogQuery {
  cursor?: AuditCursor;
  /** Audit rows with this target type. 'booking' selects the money movements. */
  targetType?: string;
  limit: number;
}

/** The staff view of the audit log and admin levels. Every call runs as the signed-in staff member. */
export interface AdminAuditRepository {
  /** Newest first, staff actions and ledger movements merged. Only an active super admin sees rows. */
  listLog(actorId: string, query: AuditLogQuery): Promise<AuditLogResponse>;
  listStaff(actorId: string): Promise<StaffMember[]>;
  /**
   * Grant, change or remove (null) a user's admin level and write the audit entry in one transaction.
   * A repeat of the current level succeeds and writes nothing.
   */
  setLevel(actorId: string, targetId: string, level: AdminLevel | null): Promise<AdminLevelOutcome>;
}

export const encodeCursor = ({ createdAt, id }: AuditCursor) =>
  Buffer.from(JSON.stringify([createdAt, id])).toString('base64url');

export function decodeCursor(text: string): AuditCursor | null {
  try {
    const [createdAt, id] = JSON.parse(Buffer.from(text, 'base64url').toString()) as unknown[];
    const ok =
      typeof createdAt === 'string' &&
      typeof id === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$/.test(createdAt) &&
      !Number.isNaN(Date.parse(createdAt)) &&
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
    return ok ? { createdAt, id } : null;
  } catch {
    return null;
  }
}

/** Only these keys of an entry's details leave the API. */
export function auditDetails(details: unknown): Record<string, unknown> {
  const source = details && typeof details === 'object' ? (details as Record<string, unknown>) : {};
  return Object.fromEntries(
    ['from', 'to', 'reason'].filter((key) => key in source).map((key) => [key, source[key]]),
  );
}

import type { DisputeResolutionRequest } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import type { AdminDisputeRepository, ResolveDisputeOutcome, StoredDisputeDetail } from './dispute.repository';

export class PostgresAdminDisputeRepository implements AdminDisputeRepository {
  constructor(private readonly db: Db) {}

  private async read(actorId: string, id: string | null) {
    try {
      return await this.db.asUser(actorId, async (tx) => {
        const { rows } = await tx.query<{ id: string; title: string; created_at: Date; detail: StoredDisputeDetail | null }>(
          'select * from public.read_admin_disputes($1) order by created_at, id', [id],
        );
        return rows;
      });
    } catch (error) {
      if (error instanceof DbError && error.code === '42501') return 'forbidden' as const;
      throw error;
    }
  }

  async list(actorId: string) {
    const rows = await this.read(actorId, null);
    return rows === 'forbidden' ? rows : rows.map(({ id, title, created_at }) => ({
      id, title, createdAt: created_at.toISOString(),
    }));
  }

  async detail(actorId: string, id: string) {
    const rows = await this.read(actorId, id);
    return rows === 'forbidden' ? rows : rows[0]?.detail ?? 'not_found';
  }

  async resolve(actorId: string, id: string, input: DisputeResolutionRequest): Promise<ResolveDisputeOutcome> {
    try {
      return await this.db.asUser(actorId, async (tx) => {
        const { rows: [row] } = await tx.query<{ outcome: Exclude<ResolveDisputeOutcome, string> }>(
          'select public.resolve_dispute($1, $2, $3) as outcome',
          [id, input.decision, input.decision === 'split' ? input.workerCents : null],
        );
        return row!.outcome;
      });
    } catch (error) {
      if (error instanceof DbError) {
        switch (error.code) {
          case '42501': return 'forbidden';
          case 'P0002': return 'not_found';
          case 'JK003': return 'bad_amount';
          case 'JK004': return 'already_resolved';
          case 'JK005': return 'invalid_state';
        }
      }
      throw error;
    }
  }
}

import { DbError, type Db, type Tx } from '../db';
import type { BlockRepository, BlockResult } from './block.repository';

async function lockPair(tx: Tx, a: string, b: string) {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended(
       'blocks:' || least($1::uuid, $2::uuid)::text || ':' || greatest($1::uuid, $2::uuid)::text, 0
     ))`,
    [a, b],
  );
}

/** Call before taking application row locks and in the same transaction as the protected write. */
export async function isBlockedBetween(tx: Tx, actorId: string, peerId: string): Promise<boolean> {
  await lockPair(tx, actorId, peerId);
  await tx.query("select set_config('app.block_peer_id', $1, true)", [peerId]);
  const { rows: [status] } = await tx.query<{ blocked: boolean }>(
    'select public.is_blocked_between() as blocked',
  );
  return status!.blocked;
}

export async function blockedPeers(tx: Tx, peerIds: string[]): Promise<Set<string>> {
  if (!peerIds.length) return new Set();
  // CASE makes Postgres set the peer before is_blocked_between() reads the setting.
  const { rows } = await tx.query<{ id: string }>(
    `select p.id from unnest($1::uuid[]) p(id)
      where case when set_config('app.block_peer_id', p.id::text, true) <> '' then public.is_blocked_between() end`,
    [peerIds],
  );
  return new Set(rows.map(({ id }) => id));
}

export class PostgresBlockRepository implements BlockRepository {
  constructor(private readonly db: Db) {}

  get(blockerId: string, blockedId: string): Promise<BlockResult> {
    return this.withTarget(blockerId, blockedId, async (tx) => {
      const result = await tx.query(
        'select 1 from public.blocks where blocker_id = $1 and blocked_id = $2', [blockerId, blockedId],
      );
      return !!result.rowCount;
    });
  }

  set(blockerId: string, blockedId: string, blocked: boolean): Promise<BlockResult> {
    return this.withTarget(blockerId, blockedId, async (tx) => {
      await lockPair(tx, blockerId, blockedId);
      const pair = [blockerId, blockedId];
      if (blocked) {
        await tx.query(
          `insert into public.blocks (blocker_id, blocked_id) values ($1, $2)
           on conflict (blocker_id, blocked_id) do nothing`, pair,
        );
      } else {
        await tx.query('delete from public.blocks where blocker_id = $1 and blocked_id = $2', pair);
      }
      return blocked;
    });
  }

  private async withTarget(blockerId: string, blockedId: string, work: (tx: Tx) => Promise<boolean>): Promise<BlockResult> {
    if (blockerId === blockedId) return 'cannot_block_self';
    try {
      return await this.db.asUser(blockerId, async (tx) => {
        const result = await tx.query('select 1 from public.users where id = $1', [blockedId]);
        return result.rowCount ? work(tx) : 'not_found';
      });
    } catch (error) {
      if (error instanceof DbError && error.code === '23503' && error.constraint === 'blocks_blocked_id_fkey')
        return 'not_found';
      throw error;
    }
  }
}

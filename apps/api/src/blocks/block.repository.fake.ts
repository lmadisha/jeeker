import type { UserRepository } from '../accounts/user.repository';
import type { BlockRepository, BlockResult } from './block.repository';

export class InMemoryBlockRepository implements BlockRepository {
  private readonly blocks = new Set<string>();

  constructor(private readonly users: Pick<UserRepository, 'findById'>) {}

  async get(blockerId: string, blockedId: string): Promise<BlockResult> {
    if (blockerId === blockedId) return 'cannot_block_self';
    if (!await this.users.findById(blockedId)) return 'not_found';
    return this.blocks.has(`${blockerId}:${blockedId}`);
  }

  async set(blockerId: string, blockedId: string, blocked: boolean): Promise<BlockResult> {
    const current = await this.get(blockerId, blockedId);
    if (typeof current !== 'boolean') return current;
    const key = `${blockerId}:${blockedId}`;
    if (blocked) this.blocks.add(key);
    else this.blocks.delete(key);
    return blocked;
  }

  isBlockedBetween(a: string, b: string): boolean {
    return this.blocks.has(`${a}:${b}`) || this.blocks.has(`${b}:${a}`);
  }
}

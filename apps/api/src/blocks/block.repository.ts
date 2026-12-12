export type BlockResult = boolean | 'not_found' | 'cannot_block_self';

export interface BlockRepository {
  get(blockerId: string, blockedId: string): Promise<BlockResult>;
  set(blockerId: string, blockedId: string, blocked: boolean): Promise<BlockResult>;
}

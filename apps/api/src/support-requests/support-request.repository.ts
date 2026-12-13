import type { CreateSupportRequest, SupportRequest } from '@jeeker/shared';

export type SupportCreateResult = { request: SupportRequest; replayed: boolean } | 'not_found' | 'idempotency_conflict';
export type SupportCloseResult = { request: SupportRequest; replayed: boolean } | 'forbidden' | 'not_found' | 'idempotency_conflict';

export interface SupportRequestRepository {
  create(userId: string, key: string, input: CreateSupportRequest): Promise<SupportCreateResult>;
  listMine(userId: string): Promise<SupportRequest[]>;
  listForStaff(userId: string): Promise<SupportRequest[]>;
  close(userId: string, id: string, key: string): Promise<SupportCloseResult>;
}

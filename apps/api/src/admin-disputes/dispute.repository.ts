import type {
  AdminDisputeDetail, AdminDisputeItem, DisputeResolution, DisputeResolutionRequest,
} from '@jeeker/shared';

export interface StoredDisputeDetail extends Omit<AdminDisputeDetail, 'evidence'> {
  evidenceKeys: string[];
  proofKeys: string[];
  raisedBy: string;
}

export type ResolveDisputeOutcome =
  | 'not_found' | 'forbidden' | 'bad_amount' | 'already_resolved' | 'invalid_state'
  | { bookingId: string; resolution: DisputeResolution; replayed: boolean };

export interface AdminDisputeRepository {
  list(actorId: string): Promise<AdminDisputeItem[] | 'forbidden'>;
  detail(actorId: string, id: string): Promise<StoredDisputeDetail | 'not_found' | 'forbidden'>;
  resolve(actorId: string, id: string, input: DisputeResolutionRequest): Promise<ResolveDisputeOutcome>;
}

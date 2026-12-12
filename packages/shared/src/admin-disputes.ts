import type { BookingRole, BookingStatus } from './bookings';
import type { LedgerEntryType } from './ledger';

export interface AdminDisputeItem {
  id: string;
  title: string;
  createdAt: string;
}

export interface AdminDisputeQueueResponse {
  disputes: AdminDisputeItem[];
}

export type DisputeResolutionRequest = { decision: 'release' | 'refund' } | { decision: 'split'; workerCents: number };

export function disputeAmounts(input: DisputeResolutionRequest, priceCents: number, feeCents: number) {
  if (input.decision === 'split' &&
    (!Number.isSafeInteger(input.workerCents) || input.workerCents < 1 || input.workerCents >= priceCents)) return;
  const workerPayoutCents = input.decision === 'split' ? input.workerCents : input.decision === 'release' ? priceCents : 0;
  const platformFeeCents = input.decision === 'refund' ? 0 : feeCents;
  return { workerPayoutCents, platformFeeCents, clientRefundCents: priceCents + feeCents - workerPayoutCents - platformFeeCents };
}

export interface DisputeResolution {
  id: string;
  decision: DisputeResolutionRequest['decision'];
  status: 'resolved';
  bookingStatus: 'completed' | 'refunded';
  clientRefundCents: number;
  workerPayoutCents: number;
  platformFeeCents: number;
  currency: string;
}
export interface DisputeResolutionResponse { resolution: DisputeResolution }

export interface AdminDisputeDetail {
  id: string;
  createdAt: string;
  reason: string;
  evidence: { url: string }[];
  booking: {
    id: string;
    title: string;
    status: BookingStatus;
    startsAt: string;
    fundedAt: string | null;
    markedDoneAt: string | null;
    priceCents: number;
    feeCents: number;
    currency: string;
    clientFirstName: string | null;
    workerFirstName: string | null;
  };
  messages: { id: string; sender: BookingRole; body: string; createdAt: string }[];
  ledger: { id: string; type: LedgerEntryType; amountCents: number; currency: string; createdAt: string }[];
  resolution: DisputeResolution | null;
}
export interface AdminDisputeDetailResponse { dispute: AdminDisputeDetail }

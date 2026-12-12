import type { PaymentItem, PaymentReceipt } from '@jeeker/shared';

/** The client's own charges and refunds, read from the ledger. */
export interface PaymentRepository {
  /** Newest first. Only bookings where `clientId` is the client. */
  list(clientId: string): Promise<PaymentItem[]>;
  /** null when the entry is not a charge or refund of one of the client's bookings. */
  receipt(clientId: string, id: string): Promise<PaymentReceipt | null>;
}

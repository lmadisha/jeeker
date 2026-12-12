/** A charge is a ledger hold, a refund is a ledger refund. */
export type PaymentKind = 'charge' | 'refund';

/** One row of C-10: GET /v1/me/payments. `id` is the ledger entry id. */
export interface PaymentItem {
  id: string;
  kind: PaymentKind;
  bookingId: string;
  jobTitle: string | null;
  workerFirstName: string | null;
  amountCents: number;
  currency: string;
  createdAt: string;
}

export interface PaymentsResponse {
  payments: PaymentItem[];
}

/** GET /v1/me/payments/{id}/receipt. Never a provider id or card detail. */
export interface PaymentReceipt {
  receiptNumber: string;
  kind: PaymentKind;
  date: string;
  jobTitle: string | null;
  workerFirstName: string | null;
  bookingId: string;
  amountCents: number;
  currency: string;
  /** Charges only: the part of the amount that is the service fee. */
  serviceFeeCents?: number;
}

export interface PaymentReceiptResponse {
  receipt: PaymentReceipt;
}

/** Stable and derived from the ledger entry id: JK- and the first 8 hex characters, upper case. */
export function receiptNumber(ledgerId: string): string {
  return `JK-${ledgerId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

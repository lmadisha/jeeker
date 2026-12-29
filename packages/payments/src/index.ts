import type { Money } from '@jeeker/shared';

export interface PaymentRequest {
  readonly reference: string;
  readonly amount: Money;
  readonly idempotencyKey: string;
  readonly returnUrl?: string;
}

export interface CheckoutRequest extends PaymentRequest {
  readonly expiresAt?: string;
}

export interface Checkout {
  readonly url: string;
}

export interface PayoutRequest extends PaymentRequest {
  readonly destination: string;
}

/** Pays back exactly this charge, in full, and nothing else on the reference. */
export interface ChargeRefundRequest extends PaymentRequest {
  /** ProviderEvent.id of the charge. */
  readonly chargeId: string;
}

/** Bank details go to the provider and are never stored. Only the token it returns is kept. */
export interface BankAccountDetails {
  readonly accountHolder: string;
  readonly bankCode: string;
  readonly accountNumber: string;
  readonly accountType: 'cheque' | 'savings';
}

export interface PayoutAccountRequest {
  /** The worker's user ID. */
  readonly reference: string;
  readonly idempotencyKey: string;
  readonly details: BankAccountDetails;
}

export interface PaymentOperation {
  readonly id: string;
}

/** Half-open UTC interval, including from and excluding to. */
export interface TransactionRange {
  from: string;
  to: string;
}

export interface ProviderTransaction {
  readonly id: string;
  readonly reference: string;
  readonly type: 'charge' | 'refund' | 'payout';
  readonly amount: Money;
  readonly at: string;
}

export type ProviderHeaders = Readonly<Record<string, string | readonly string[] | undefined>>;

export interface ProviderEvent {
  /** Names the charge, not the message: every message about one charge has the same id. */
  readonly id: string;
  readonly type: 'CHARGE_SUCCEEDED' | 'CHARGE_FAILED';
  readonly reference: string;
  readonly amount: Money;
}

export type VerificationResult =
  | { readonly ok: true; readonly event: ProviderEvent }
  | { readonly ok: false; readonly reason: 'invalid_signature' | 'invalid_event' };

export interface PaymentProvider {
  /**
   * Start checkout for a hold. Funding is confirmed by a verified provider event.
   * When expiresAt is provided as an ISO 8601 timestamp, the adapter must make the
   * provider session expire at or before that time.
   */
  createCheckout(request: CheckoutRequest): Promise<Checkout>;
  releasePayout(request: PayoutRequest): Promise<PaymentOperation>;
  refund(request: PaymentRequest): Promise<PaymentOperation>;
  refundCharge(request: ChargeRefundRequest): Promise<PaymentOperation>;
  listTransactions(range: TransactionRange): Promise<ProviderTransaction[]>;
  /**
   * Register a worker's bank account with the provider. Adapters must never log or keep the
   * details. An adapter that cannot do this yet throws a clear not-supported error.
   */
  registerPayoutAccount(request: PayoutAccountRequest): Promise<{ token: string }>;
  /**
   * Authenticate the original request bytes and return a failure for invalid messages.
   * Verification does not reject replays. Before applying an event, callers must
   * deduplicate on event.id, which is saved as provider_event_id in the ledger or in unmatched_charges.
   * Real adapters should reject stale messages using the provider's timestamp header
   * if one is available.
   */
  verifyMessage(rawBody: Uint8Array, headers: ProviderHeaders): Promise<VerificationResult>;
}

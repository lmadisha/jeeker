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

export interface RefundRequest extends PaymentRequest {
  readonly chargeId?: string;
}

export interface PaymentOperation {
  readonly id: string;
}

export type ProviderHeaders = Readonly<Record<string, string | readonly string[] | undefined>>;

export interface ProviderEvent {
  /** Non-empty, trimmed, at most 255 characters. */
  readonly id: string;
  readonly type: 'CHARGE_SUCCEEDED' | 'CHARGE_FAILED';
  /** Non-empty, at most 255 characters. Preserve the original provider reference. */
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
  /**
   * Refund money the provider took. `chargeId` is the provider event id of the charge to refund.
   * Adapters must refund that charge, not every charge on `reference`: a duplicate charge shares
   * the booking reference with the charge that funded it (#218).
   */
  refund(request: RefundRequest): Promise<PaymentOperation>;
  /**
   * Authenticate the original request bytes and return a failure for invalid messages.
   * Verification does not reject replays. Before applying an event, callers must
   * deduplicate on event.id using the ledger and unmatched-charge outbox.
   * Real adapters should reject stale messages using the provider's timestamp header
   * if one is available.
   */
  verifyMessage(rawBody: Uint8Array, headers: ProviderHeaders): Promise<VerificationResult>;
}

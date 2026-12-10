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

export interface PaymentOperation {
  readonly id: string;
}

export type ProviderHeaders = Readonly<Record<string, string | readonly string[] | undefined>>;

export interface ProviderEvent {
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
  /**
   * Authenticate the original request bytes and return a failure for invalid messages.
   * Verification does not reject replays. Before applying an event, callers must
   * deduplicate on event.id using the ledger's unique provider_event_id from #49.
   * Real adapters should reject stale messages using the provider's timestamp header
   * if one is available.
   */
  verifyMessage(rawBody: Uint8Array, headers: ProviderHeaders): Promise<VerificationResult>;
}

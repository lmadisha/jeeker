import type { Money } from '@jeeker/shared';

export interface PaymentRequest {
  readonly reference: string;
  readonly amount: Money;
  readonly idempotencyKey: string;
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
  /** Start checkout for a hold. Funding is confirmed by a verified provider event. */
  createCheckout(request: PaymentRequest): Promise<Checkout>;
  releasePayout(request: PayoutRequest): Promise<PaymentOperation>;
  refund(request: PaymentRequest): Promise<PaymentOperation>;
  /**
   * Authenticate the original request bytes and return a failure for invalid messages.
   * Verification does not reject replays. Callers MUST dedupe on event.id before
   * acting. The webhook handler in #54 uses the ledger's unique provider_event_id column.
   * Real adapters should reject stale messages using the provider's timestamp header
   * if one is available.
   */
  verifyMessage(rawBody: Uint8Array, headers: ProviderHeaders): Promise<VerificationResult>;
}

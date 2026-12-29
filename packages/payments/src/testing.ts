import { Buffer } from 'node:buffer';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { TextDecoder } from 'node:util';

import type { Money } from '@jeeker/shared';

import type {
  ChargeRefundRequest,
  Checkout,
  CheckoutRequest,
  PaymentOperation,
  PaymentProvider,
  PaymentRequest,
  PayoutAccountRequest,
  PayoutRequest,
  ProviderEvent,
  ProviderHeaders,
  ProviderTransaction,
  TransactionRange,
  VerificationResult,
} from './index';

const SIGNATURE_HEADER = 'x-fake-payment-signature';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPaymentAmount(value: unknown): value is Money {
  return (
    isRecord(value) &&
    typeof value.cents === 'number' &&
    Number.isSafeInteger(value.cents) &&
    value.cents > 0 &&
    typeof value.currency === 'string' &&
    value.currency.length === 3 &&
    /^[A-Z]{3}$/.test(value.currency)
  );
}

function isProviderEvent(value: unknown): value is ProviderEvent {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    (value.type === 'CHARGE_SUCCEEDED' || value.type === 'CHARGE_FAILED') &&
    isNonEmptyString(value.reference) &&
    isPaymentAmount(value.amount)
  );
}

interface Retry<T> {
  readonly fingerprint: string;
  readonly result: T;
}

function runOnce<T extends object>(
  retries: Map<string, Retry<T>>,
  key: string,
  fields: readonly (string | number)[],
  perform: () => T,
): T {
  if (!isNonEmptyString(key)) throw new Error('An idempotency key is required');
  const fingerprint = JSON.stringify(fields);
  const previous = retries.get(key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      throw new Error('Idempotency key was already used for a different request');
    }
    return previous.result;
  }

  const result = Object.freeze(perform());
  retries.set(key, { fingerprint, result });
  return result;
}

/** In-memory test adapter. Each checkout creates a simulated balance for settlement tests. */
export class FakePaymentProvider implements PaymentProvider {
  private readonly transactions = new Map<string, ProviderTransaction>();
  private readonly holds = new Map<string, Money & { expiresAt?: string }>();
  private readonly checkouts = new Map<string, Retry<Checkout>>();
  private readonly payouts = new Map<string, Retry<PaymentOperation>>();
  private readonly refunds = new Map<string, Retry<PaymentOperation>>();
  private readonly retryKey = randomBytes(32);
  private readonly accounts = new Map<string, Retry<{ token: string }>>();

  constructor(
    private readonly signingSecret: string,
    private readonly options: { checkoutBaseUrl?: string } = {},
  ) {
    if (!signingSecret) throw new Error('A fake payment signing secret is required');
  }

  async createCheckout({
    amount,
    reference,
    idempotencyKey,
    returnUrl,
    expiresAt,
  }: CheckoutRequest): Promise<Checkout> {
    if (!isPaymentAmount(amount))
      throw new Error('Expected positive safe integer cents and a currency code');
    if (!isNonEmptyString(reference)) throw new Error('A booking reference is required');

    return runOnce(
      this.checkouts,
      idempotencyKey,
      [reference, amount.cents, amount.currency, returnUrl ?? '', expiresAt ?? ''],
      () => {
        if (this.holds.has(reference)) throw new Error('A hold already exists for this reference');
        const base = this.options.checkoutBaseUrl ?? 'https://payments.example.test/checkout';
        const url = `${base}/${encodeURIComponent(reference)}`;
        const query = returnUrl === undefined ? '' : `?return=${encodeURIComponent(returnUrl)}`;
        this.holds.set(reference, { cents: amount.cents, currency: amount.currency, expiresAt });
        return { url: url + query };
      },
    );
  }

  isCheckoutExpired(reference: string, now = Date.now()): boolean {
    const expiresAt = this.holds.get(reference)?.expiresAt;
    return expiresAt !== undefined && Date.parse(expiresAt) <= now;
  }

  async releasePayout({
    reference,
    amount,
    destination,
    idempotencyKey,
  }: PayoutRequest): Promise<PaymentOperation> {
    if (!isPaymentAmount(amount))
      throw new Error('Expected positive safe integer cents and a currency code');
    if (!isNonEmptyString(destination)) throw new Error('A payout destination is required');

    return runOnce(
      this.payouts,
      idempotencyKey,
      [reference, amount.cents, amount.currency, destination],
      () => {
        this.debitHold(reference, amount);
        const id = `payout-${this.payouts.size + 1}`;
        this.recordTransaction(id, 'payout', reference, amount);
        return { id };
      },
    );
  }

  async refund({ reference, amount, idempotencyKey }: PaymentRequest): Promise<PaymentOperation> {
    if (!isPaymentAmount(amount))
      throw new Error('Expected positive safe integer cents and a currency code');

    return runOnce(this.refunds, idempotencyKey, [reference, amount.cents, amount.currency], () => {
      this.debitHold(reference, amount);
      const id = `refund-${this.refunds.size + 1}`;
      this.recordTransaction(id, 'refund', reference, amount);
      return { id };
    });
  }

  async refundCharge({
    chargeId,
    reference,
    amount,
    idempotencyKey,
  }: ChargeRefundRequest): Promise<PaymentOperation> {
    const fields = ['charge', chargeId, reference, amount.cents, amount.currency];
    return runOnce(this.refunds, idempotencyKey, fields, () => {
      const charge = this.transactions.get(JSON.stringify(['charge', chargeId]));
      if (
        !charge ||
        charge.reference !== reference ||
        charge.amount.cents !== amount.cents ||
        charge.amount.currency !== amount.currency
      )
        throw new Error('Unknown charge');
      const id = `refund-${this.refunds.size + 1}`;
      this.recordTransaction(id, 'refund', reference, amount);
      return { id };
    });
  }

  async listTransactions({ from, to }: TransactionRange): Promise<ProviderTransaction[]> {
    const start = Date.parse(from);
    const end = Date.parse(to);
    return [...this.transactions.values()]
      .filter(({ at }) => Date.parse(at) >= start && Date.parse(at) < end)
      .map((entry) => ({ ...entry, amount: { ...entry.amount } }));
  }

  /** Simulates a provider record that disagrees with the ledger. */
  injectTransaction(entry: ProviderTransaction): void {
    this.transactions.set(JSON.stringify([entry.type, entry.id]), { ...entry, amount: { ...entry.amount } });
  }

  /** Returns an opaque token. Only a keyed hash of the details is kept, to replay an identical retry. */
  async registerPayoutAccount({
    reference,
    idempotencyKey,
    details,
  }: PayoutAccountRequest): Promise<{ token: string }> {
    if (!isNonEmptyString(reference)) throw new Error('A payout account reference is required');
    if (!isNonEmptyString(details?.accountNumber)) throw new Error('An account number is required');
    const digest = createHmac('sha256', this.retryKey).update(JSON.stringify(details)).digest('hex');
    return runOnce(this.accounts, idempotencyKey, [reference, digest], () => ({
      token: `tok_${randomUUID().replaceAll('-', '')}`,
    }));
  }

  signMessage(rawBody: Uint8Array): Record<typeof SIGNATURE_HEADER, string> {
    return { [SIGNATURE_HEADER]: this.digest(rawBody).toString('hex') };
  }

  async verifyMessage(rawBody: Uint8Array, headers: ProviderHeaders): Promise<VerificationResult> {
    try {
      const matches = Object.entries(headers).filter(
        ([name]) => name.toLowerCase() === SIGNATURE_HEADER,
      );
      const signature = matches[0]?.[1];
      if (
        matches.length !== 1 ||
        typeof signature !== 'string' ||
        signature.length !== 64 ||
        !/^[a-f0-9]+$/i.test(signature) ||
        !timingSafeEqual(this.digest(rawBody), Buffer.from(signature, 'hex'))
      ) {
        return { ok: false, reason: 'invalid_signature' };
      }
    } catch {
      return { ok: false, reason: 'invalid_signature' };
    }

    try {
      const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody));
      if (isProviderEvent(parsed)) {
        if (parsed.type === 'CHARGE_SUCCEEDED') {
          this.recordTransaction(parsed.id, 'charge', parsed.reference, parsed.amount);
        }
        return { ok: true, event: parsed };
      }
    } catch {
      return { ok: false, reason: 'invalid_event' };
    }
    return { ok: false, reason: 'invalid_event' };
  }

  private recordTransaction(id: string, type: ProviderTransaction['type'], reference: string, amount: Money) {
    if (!this.transactions.has(JSON.stringify([type, id]))) {
      this.injectTransaction({ id, type, reference, amount, at: new Date().toISOString() });
    }
  }

  private debitHold(reference: string, amount: Money): void {
    const hold = this.holds.get(reference);
    if (!hold) throw new Error('Unknown hold');
    if (hold.currency !== amount.currency) throw new Error('Currency must match the hold currency');
    if (amount.cents > hold.cents) throw new Error('Amount exceeds the remaining hold');
    this.holds.set(reference, { ...hold, cents: hold.cents - amount.cents });
  }

  private digest(rawBody: Uint8Array): Buffer {
    return createHmac('sha256', this.signingSecret).update(rawBody).digest();
  }
}

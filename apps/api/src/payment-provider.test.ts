import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';

import type { PaymentProvider } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { expect, test } from 'vitest';

const testSecret = 'fake-payment-signing-key';
const checkoutRequest = {
  reference: 'booking-1',
  amount: { cents: 11500, currency: 'ZAR' },
  idempotencyKey: 'checkout-1',
};

function setup() {
  const fake = new FakePaymentProvider(testSecret);
  const provider: PaymentProvider = fake;
  return { fake, provider };
}

test('an API caller can create a hold and release a payout', async () => {
  const { provider } = setup();
  const checkout = await provider.createCheckout(checkoutRequest);
  expect(checkout.url).toBe('https://payments.example.test/checkout/booking-1');

  const payout = await provider.releasePayout({
    reference: checkoutRequest.reference,
    destination: 'worker-account-1',
    amount: { cents: 10000, currency: 'ZAR' },
    idempotencyKey: 'payout-1',
  });
  expect(payout.id).toBeTruthy();
});

test('FR-14 fake checkout encodes the booking reference and return URL', async () => {
  const provider = new FakePaymentProvider(testSecret, {
    checkoutBaseUrl: 'http://localhost:3001/dev/checkout',
  });
  const returnUrl = 'http://localhost:3000/bookings/id/payment?x=1&y=2';
  const checkout = await provider.createCheckout({
    ...checkoutRequest,
    reference: 'booking/1',
    returnUrl,
  });
  expect(checkout.url).toBe(
    `http://localhost:3001/dev/checkout/booking%2F1?return=${encodeURIComponent(returnUrl)}`,
  );
});

test('the fake checkout retains its deadline on retry and expires at that deadline', async () => {
  const { fake, provider } = setup();
  const expiresAt = '2099-01-01T00:00:00.000Z';
  const request = { ...checkoutRequest, expiresAt };
  const checkout = await provider.createCheckout(request);
  expect(await provider.createCheckout(request)).toBe(checkout);
  expect(fake.isCheckoutExpired(request.reference, Date.parse(expiresAt) - 1)).toBe(false);
  expect(fake.isCheckoutExpired(request.reference, Date.parse(expiresAt))).toBe(true);
  await expect(
    provider.createCheckout({ ...request, expiresAt: '2099-01-02T00:00:00.000Z' }),
  ).rejects.toThrow('different request');
});

test('an API caller can refund the hold', async () => {
  const { provider } = setup();
  await provider.createCheckout(checkoutRequest);
  const refund = {
    reference: checkoutRequest.reference,
    amount: checkoutRequest.amount,
    idempotencyKey: 'refund-1',
  };
  expect((await provider.refund(refund)).id).toBeTruthy();
  await expect(provider.refund({ ...refund, idempotencyKey: 'refund-2' })).rejects.toThrow(
    'exceeds the remaining hold',
  );
});

test('mutating calls return the original result on retry and support a split settlement', async () => {
  const { provider } = setup();
  const checkouts = await Promise.all([
    provider.createCheckout(checkoutRequest),
    provider.createCheckout(checkoutRequest),
  ]);
  const [checkout, retry] = checkouts;
  expect(retry).toEqual(checkout);
  await expect(
    provider.createCheckout({ ...checkoutRequest, idempotencyKey: 'other-checkout' }),
  ).rejects.toThrow('already exists for this reference');

  const refund = {
    reference: checkoutRequest.reference,
    amount: { cents: 5750, currency: 'ZAR' },
    idempotencyKey: 'partial-refund',
  };
  expect(await provider.refund(refund)).toEqual(await provider.refund(refund));

  const payout = {
    reference: checkoutRequest.reference,
    destination: 'worker-account-1',
    amount: { cents: 5000, currency: 'ZAR' },
    idempotencyKey: 'partial-payout',
  };
  const released = await provider.releasePayout(payout);
  expect(await provider.releasePayout(payout)).toEqual(released);
  await expect(
    provider.releasePayout({ ...payout, destination: 'worker-account-2' }),
  ).rejects.toThrow('different request');
  await expect(
    provider.releasePayout({ ...payout, idempotencyKey: 'extra-payout' }),
  ).rejects.toThrow('exceeds the remaining hold');
});

test('the fake rejects fractional cents and a settlement in a different currency', async () => {
  const { provider } = setup();
  await expect(
    provider.createCheckout({
      ...checkoutRequest,
      amount: { cents: 1.5, currency: 'ZAR' },
    }),
  ).rejects.toThrow('positive safe integer cents');
  await provider.createCheckout(checkoutRequest);
  await expect(
    provider.refund({
      reference: checkoutRequest.reference,
      amount: { cents: 100, currency: 'USD' },
      idempotencyKey: 'wrong-currency',
    }),
  ).rejects.toThrow('match the hold currency');
});

const providerEvent = {
  id: 'event-1',
  type: 'CHARGE_SUCCEEDED',
  reference: checkoutRequest.reference,
  amount: checkoutRequest.amount,
};

test('verification authenticates the exact raw bytes and returns the typed event', async () => {
  const { fake, provider } = setup();
  const rawBody = Buffer.from(JSON.stringify(providerEvent, null, 2));
  const signature = createHmac('sha256', testSecret).update(rawBody).digest('hex');
  expect(fake.signMessage(rawBody)).toEqual({ 'x-fake-payment-signature': signature });
  expect(await provider.verifyMessage(rawBody, { 'X-Fake-Payment-Signature': signature })).toEqual({
    ok: true,
    event: providerEvent,
  });
});

test('verification rejects missing, altered, and ambiguous signatures', async () => {
  const { fake, provider } = setup();
  const rawBody = Buffer.from(JSON.stringify(providerEvent));
  const headers = fake.signMessage(rawBody);
  expect(await provider.verifyMessage(rawBody, {})).toEqual({
    ok: false,
    reason: 'invalid_signature',
  });
  expect(await provider.verifyMessage(Buffer.concat([rawBody, Buffer.from(' ')]), headers)).toEqual(
    { ok: false, reason: 'invalid_signature' },
  );
  expect(await provider.verifyMessage(rawBody, { 'x-fake-payment-signature': 'broken' })).toEqual({
    ok: false,
    reason: 'invalid_signature',
  });
  expect(
    await provider.verifyMessage(rawBody, {
      ...headers,
      'X-Fake-Payment-Signature': headers['x-fake-payment-signature'],
    }),
  ).toEqual({ ok: false, reason: 'invalid_signature' });
});

test('verification rejects signed malformed JSON and invalid events without throwing', async () => {
  const { fake, provider } = setup();
  for (const body of [
    '{',
    'null',
    JSON.stringify({ ...providerEvent, type: 'UNRECOGNIZED' }),
    JSON.stringify({ ...providerEvent, amount: { ...providerEvent.amount, cents: 1.5 } }),
  ]) {
    const rawBody = Buffer.from(body);
    expect(await provider.verifyMessage(rawBody, fake.signMessage(rawBody))).toEqual({
      ok: false,
      reason: 'invalid_event',
    });
  }
});

test('FR-15 registering a payout account returns an opaque token and replays an identical retry', async () => {
  const { provider } = setup();
  const details = { accountHolder: 'Thandi Test', bankCode: '250655', accountNumber: '62012345678', accountType: 'cheque' as const };
  const request = { reference: 'worker-1', idempotencyKey: 'account-1', details };
  const { token } = await provider.registerPayoutAccount(request);
  expect(token).toMatch(/^tok_/);
  expect(token).not.toContain(details.accountNumber);
  expect(await provider.registerPayoutAccount(request)).toEqual({ token });
  await expect(
    provider.registerPayoutAccount({ ...request, details: { ...details, accountNumber: '62099999999' } }),
  ).rejects.toThrow('different request');
});

test('refundCharge gives back exactly the stored charge, once, and leaves the hold alone', async () => {
  const { fake, provider } = setup();
  const range = { from: new Date().toISOString(), to: new Date(Date.now() + 60_000).toISOString() };
  await provider.createCheckout(checkoutRequest);
  const body = Buffer.from(JSON.stringify(providerEvent));
  await provider.verifyMessage(body, fake.signMessage(body));
  const refund = {
    chargeId: providerEvent.id,
    reference: providerEvent.reference,
    amount: providerEvent.amount,
    idempotencyKey: 'late-refund',
  };

  for (const wrong of [
    { chargeId: 'event-2' },
    { amount: { cents: 11499, currency: 'ZAR' } },
    { amount: { cents: 11500, currency: 'USD' } },
    { reference: 'booking-2' },
  ]) {
    await expect(provider.refundCharge({ ...refund, ...wrong })).rejects.toThrow('Unknown charge');
  }
  const first = await provider.refundCharge(refund);
  expect(await provider.refundCharge(refund)).toEqual(first);
  await provider.releasePayout({
    reference: checkoutRequest.reference,
    destination: 'worker-account-1',
    amount: checkoutRequest.amount,
    idempotencyKey: 'payout-1',
  });

  const entries = await provider.listTransactions(range);
  expect(entries.filter(({ type }) => type === 'refund')).toMatchObject([
    { id: first.id, reference: providerEvent.reference, amount: providerEvent.amount },
  ]);
});

test('lists only successful charges, refunds and payouts, once per operation', async () => {
  const provider = new FakePaymentProvider(testSecret);
  const from = new Date().toISOString();
  const reference = 'booking-reconciliation';
  const charge = { cents: 1000, currency: 'ZAR' };
  await provider.createCheckout({ reference, amount: charge, idempotencyKey: 'checkout' });
  const range = { from, to: new Date(Date.now() + 60_000).toISOString() };
  await expect(provider.listTransactions(range)).resolves.toEqual([]);

  for (const type of ['CHARGE_FAILED', 'CHARGE_SUCCEEDED', 'CHARGE_SUCCEEDED']) {
    const body = Buffer.from(JSON.stringify({ id: type, type, reference, amount: charge }));
    expect((await provider.verifyMessage(body, provider.signMessage(body))).ok).toBe(true);
  }
  const refund = { reference, amount: { cents: 300, currency: 'ZAR' }, idempotencyKey: 'refund' };
  const payout = { reference, amount: { cents: 600, currency: 'ZAR' }, idempotencyKey: 'payout', destination: 'test-token' };
  await provider.refund(refund);
  await provider.refund(refund);
  await provider.releasePayout(payout);
  await provider.releasePayout(payout);
  const entries = await provider.listTransactions(range);
  expect(entries.map(({ type, amount, reference: booking }) => [type, amount.cents, booking])).toEqual([
    ['charge', 1000, reference], ['refund', 300, reference], ['payout', 600, reference],
  ]);
});

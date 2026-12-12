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

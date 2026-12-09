import { expect, test } from 'vitest';

import { paymentWaitState } from './bookings';

test.each([
  ['awaiting_payment', false, 'waiting'],
  ['awaiting_payment', true, 'timed_out'],
  ['funded', false, 'confirmed'],
  ['completed', true, 'confirmed'],
  ['cancelled', false, 'closed'],
  ['disputed', false, 'confirmed'],
  ['refunded', false, 'closed'],
] as const)('FR-14 maps %s with elapsed timeout %s to %s', (status, timedOut, state) => {
  expect(paymentWaitState(status, timedOut)).toBe(state);
});

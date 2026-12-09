import { expect, test } from 'vitest';

import { bookingGroup, paymentWaitState } from './bookings';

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

test.each([
  ['awaiting_payment', null, 'upcoming'],
  ['funded', 'upcoming', 'upcoming'],
  ['marked_done', 'to_confirm', 'to_confirm'],
  ['completed', 'completed', 'completed'],
  ['disputed', 'disputed', 'disputed'],
  ['cancelled', 'completed', 'completed'],
  ['refunded', 'completed', 'completed'],
] as const)('groups %s for each booking role', (status, worker, client) => {
  expect(bookingGroup(status, 'worker')).toBe(worker);
  expect(bookingGroup(status, 'client')).toBe(client);
});

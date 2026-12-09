import { expect, test } from 'vitest';

import { cancellationSummary } from './constants';

test('cancellationSummary fills policy placeholders and leaves unknown ones', () => {
  expect(
    cancellationSummary(
      '{graceMinutes}m {fullRefundHours}h {partialRefundPercent}% {lateHours}h {lateRefundPercent}% {other}',
    ),
  ).toBe('10m 24h 75% 2h 50% {other}');
});

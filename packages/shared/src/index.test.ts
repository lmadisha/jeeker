import { expect, test } from 'vitest';

import * as shared from '@jeeker/shared';

test('resolves the shared workspace entry', () => {
  expect(shared).toBeDefined();
});

test('sign-in constants', () => {
  const { E164_PATTERN, PIN_LENGTH, PIN_RESEND_WAIT_SECONDS } = shared;
  expect(E164_PATTERN.test('+27821234567')).toBe(true);
  expect(E164_PATTERN.test('0821234567')).toBe(false);
  expect(PIN_LENGTH).toBe(6);
  expect(PIN_RESEND_WAIT_SECONDS).toBeGreaterThan(0);
});

test('normalizePhone strips typing marks', () => {
  expect(shared.normalizePhone(' +27 (82) 123-4567 ')).toBe('+27821234567');
});

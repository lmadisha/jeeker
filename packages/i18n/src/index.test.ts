import { expect, test } from 'vitest';

import { en, errorText, myApplicationsErrorText } from '.';

test('errorText maps codes and falls back', () => {
  expect(errorText('invalid_pin')).toBe(en.errors.invalid_pin);
  expect(errorText('nope')).toBe(en.errors.unknown);
});

test('myApplicationsErrorText explains a withdrawal blocked by payment', () => {
  expect(myApplicationsErrorText('booking_pending', 'fallback')).toBe(en.errors.booking_pending);
  expect(myApplicationsErrorText('server_error', 'fallback')).toBe('fallback');
});

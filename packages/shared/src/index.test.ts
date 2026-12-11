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

test('formats and converts a South African national number', () => {
  expect(shared.formatNational('ZA', '0294924995')).toBe('029 492 4995');
  expect(shared.toE164('ZA', '0294924995')).toBe('+27294924995');
  expect(shared.formatNational('ZA', '294924995')).toBe('29 492 4995');
  expect(shared.toE164('ZA', '294924995')).toBe('+27294924995');
  expect(shared.toE164('ZA', '029')).toBeNull();
});

test('keeps the leading zero of an Italian landline in E.164', () => {
  expect(shared.toE164('IT', '02 3661 8300')).toBe('+390236618300');
});

test('detects the country and national number from an international number', () => {
  expect(shared.detectCountry('+27 82 123 4567')).toEqual({ country: 'ZA', nationalNumber: '082 123 4567' });
  expect(shared.detectCountry('082 123 4567')).toBeNull();
});

test('leaves a digit at the end of a partial number so backspace can remove it', () => {
  expect(shared.formatNational('US', '212')).toBe('(212');
  expect(shared.formatNational('US', '(21')).toBe('21');
});

test('isAppPath accepts only in-app routes', () => {
  const { isAppPath } = shared;
  for (const ok of ['/bookings/abc', '/jobs/1/applicants', '/']) expect(isAppPath(ok)).toBe(true);
  for (const bad of ['//evil.com', 'https://evil.com', 'jeeker://x', '/a?b=1', '/a b', '', undefined, 5]) expect(isAppPath(bad)).toBe(false);
});

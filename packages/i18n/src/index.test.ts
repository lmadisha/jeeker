import { expect, test } from 'vitest';

import { en, errorText } from '.';

test('errorText maps codes and falls back', () => {
  expect(errorText('invalid_pin')).toBe(en.errors.invalid_pin);
  expect(errorText('nope')).toBe(en.errors.unknown);
});

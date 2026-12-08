import { expect, test } from 'vitest';

import { ageInYears, parseIsoDate } from './dates';

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const born = parseIsoDate('2008-12-08')!;

test('the birthday itself is the new age, the day before is not', () => {
  expect(ageInYears(born, at('2026-12-08'))).toBe(18);
  expect(ageInYears(born, at('2026-12-07'))).toBe(17);
  expect(ageInYears(born, at('2026-12-09'))).toBe(18);
});

test('a 29 February birthday turns a year older on 1 March in a common year', () => {
  const leap = parseIsoDate('2008-02-29')!;
  expect(ageInYears(leap, at('2026-02-28'))).toBe(17);
  expect(ageInYears(leap, at('2026-03-01'))).toBe(18);
});

test.each(['2001-02-30', '2001-13-01', '2001-1-1', '01-01-2001', '1899-12-31', '', 20010101, null])(
  'parseIsoDate rejects %s',
  (input) => expect(parseIsoDate(input)).toBeNull(),
);

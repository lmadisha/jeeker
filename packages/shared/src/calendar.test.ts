import { expect, test } from 'vitest';

import { calendarDayLabel, dateInRange, halfHourSlots, localDateValue, monthGrid, nextMonth, offsetCalendarDay, previousMonth } from './calendar';

test('builds Monday-first weeks and accounts for leap years', () => {
  expect(monthGrid(2024, 2)[0]).toEqual([null, null, null, '2024-02-01', '2024-02-02', '2024-02-03', '2024-02-04']);
  expect(monthGrid(2024, 2).at(-1)).toEqual(['2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', null, null, null]);
  expect(monthGrid(2021, 2)).toHaveLength(4);
  expect(monthGrid(2026, 11)).toHaveLength(6);
});

test('moves across year boundaries', () => {
  expect(previousMonth({ year: 2026, month: 1 })).toEqual({ year: 2025, month: 12 });
  expect(nextMonth({ year: 2026, month: 12 })).toEqual({ year: 2027, month: 1 });
  expect(offsetCalendarDay('2024-02-28', 1)).toBe('2024-02-29');
  expect(offsetCalendarDay('2027-01-01', -1)).toBe('2026-12-31');
});

test('formats local parts and compares inclusive optional bounds', () => {
  expect(localDateValue(new Date(2026, 0, 2, 23, 30))).toBe('2026-01-02');
  expect(dateInRange('2026-01-02', '2026-01-02', '2026-01-02')).toBe(true);
  expect(dateInRange('2026-01-01', '2026-01-02')).toBe(false);
  expect(dateInRange('2026-01-03', undefined, '2026-01-02')).toBe(false);
  expect(dateInRange('1980-01-01')).toBe(true);
  expect(calendarDayLabel('2026-11-14')).toBe('Sat 14 Nov');
  expect(calendarDayLabel('2026-12-04')).toBe('Fri 4 Dec');
  expect(calendarDayLabel('2026-12-04', true)).toBe('Friday 4 December 2026');
});

test('lists every half-hour slot in order', () => {
  expect(halfHourSlots).toHaveLength(48);
  expect(halfHourSlots.slice(0, 3)).toEqual(['00:00', '00:30', '01:00']);
  expect(halfHourSlots.at(-1)).toBe('23:30');
  expect(new Set(halfHourSlots).size).toBe(48);
});

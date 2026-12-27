import { expect, test } from 'vitest';

import { browseDistance, jobRowDetails } from '.';

const start = 'Sat 14 Nov, 19:00';

test('browseDistance drops a zero decimal', () => {
  expect(browseDistance(800)).toBe('800 m');
  expect(browseDistance(4000)).toBe('4 km');
  expect(browseDistance(4100)).toBe('4.1 km');
});

test('jobRowDetails joins urgent, start, distance and suburb', () => {
  expect(jobRowDetails({ start, metres: 4000, area: 'Rosebank' })).toBe(`${start} · 4 km · Rosebank`);
  expect(jobRowDetails({ start, metres: 4000, area: 'Rosebank', urgent: true })).toBe(`Urgent · ${start} · 4 km · Rosebank`);
});

test('jobRowDetails shows a distance of 0 and leaves out missing and blank parts', () => {
  expect(jobRowDetails({ start, metres: 0 })).toBe(`${start} · 0 m`);
  for (const area of [undefined, null, '', '   ']) expect(jobRowDetails({ start, metres: 800, area })).toBe(`${start} · 800 m`);
  expect(jobRowDetails({ start, area: 'Rosebank' })).toBe(`${start} · Rosebank`);
});

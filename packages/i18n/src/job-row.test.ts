import { expect, test } from 'vitest';

import { applicantReasonText, browseDistance, jobReasonText, jobRowDetails } from '.';

const start = 'Sat 14 Nov, 19:00';

test('browseDistance shows whole kilometres', () => {
  expect(browseDistance(0)).toBe('Less than 1 km');
  // A card saved on a phone may still hold a distance in 100 m steps.
  expect(browseDistance(400)).toBe('Less than 1 km');
  expect(browseDistance(1200)).toBe('1 km');
  expect(browseDistance(12_400)).toBe('12 km');
});

test('a reason at 0 m says less than 1 km in the middle of its sentence', () => {
  const params = { distance_m: 0 };
  expect(jobReasonText({ source: 'rules', code: 'near_you', params })).toBe('Close to you, less than 1 km away');
  expect(applicantReasonText({ source: 'rules', code: 'close_by', params })).toBe('Works nearby, less than 1 km away');
});

test('jobRowDetails joins urgent, start, distance and suburb', () => {
  expect(jobRowDetails({ start, metres: 4000, area: 'Rosebank' })).toBe(`${start} · 4 km · Rosebank`);
  expect(jobRowDetails({ start, metres: 4000, area: 'Rosebank', urgent: true })).toBe(`Urgent · ${start} · 4 km · Rosebank`);
});

test('jobRowDetails shows a distance of 0 and leaves out missing and blank parts', () => {
  expect(jobRowDetails({ start, metres: 0 })).toBe(`${start} · Less than 1 km`);
  for (const area of [undefined, null, '', '   ']) expect(jobRowDetails({ start, metres: 1000, area })).toBe(`${start} · 1 km`);
  expect(jobRowDetails({ start, area: 'Rosebank' })).toBe(`${start} · Rosebank`);
});

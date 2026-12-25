import { MATCH_WEIGHTS } from '@jeeker/shared';
import { expect, test } from 'vitest';

import { applicantRulesReason, rankApplicants, scoreMatch, type MatchInput, type Rankable } from './score';

const week = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
// 2026-12-14 is a Monday in Johannesburg.
const monday = new Date('2026-12-14T08:00:00+02:00');
const base: MatchInput = {
  sameCategory: true,
  distanceKm: 0,
  maxDistanceKm: 10,
  availableDays: week,
  jobStartsAt: monday,
  ratingAvg: 5,
  categoryAverageRating: null,
  jobsCompleted: 100,
  cancellations: 0,
};
const score = (change: Partial<MatchInput>) => scoreMatch({ ...base, ...change });

test('weights sum to one, so the best possible match scores about one', () => {
  expect(Object.values<number>(MATCH_WEIGHTS).reduce((a, b) => a + b)).toBeCloseTo(1);
  expect(score({})).toBeGreaterThan(0.99);
});

test('hard zeros: category, distance, weekday', () => {
  expect(score({ sameCategory: false })).toBe(0);
  expect(score({ distanceKm: null })).toBe(0);
  expect(score({ distanceKm: 10.1 })).toBe(0);
  expect(score({ availableDays: ['tue'] })).toBe(0);
});

test('the weekday is read in Johannesburg, not UTC', () => {
  const lateSunday = new Date('2026-12-13T22:30:00Z'); // Monday 00:30 in Johannesburg
  expect(score({ jobStartsAt: lateSunday, availableDays: ['mon'] })).toBeGreaterThan(0);
  expect(score({ jobStartsAt: lateSunday, availableDays: ['sun'] })).toBe(0);
});

test('each component', () => {
  const none = { distanceKm: 10, ratingAvg: 0, jobsCompleted: 0, cancellations: 1e9 };
  const floor = score(none);
  expect(score({ ...none, distanceKm: 5 }) - floor).toBeCloseTo(0.35 * 0.5);
  expect(score({ ...none, ratingAvg: 2.5 }) - floor).toBeCloseTo(0.3 * 0.5);
  expect(score({ ...none, jobsCompleted: 3 }) - floor).toBeCloseTo(0.2 * (1 - Math.exp(-1)));
  expect(score({ ...none, cancellations: 1 }) - floor).toBeCloseTo(0.15 * 0.5);
});

test('a new worker gets the category average, or 4 when there is none', () => {
  const unrated = { ratingAvg: null, distanceKm: 10, jobsCompleted: 0, cancellations: 1e9 };
  expect(score({ ...unrated, categoryAverageRating: 3 })).toBeCloseTo(0.3 * 0.6);
  expect(score(unrated)).toBeCloseTo(0.3 * 0.8);
});

test('the same input always gives the same score', () => {
  expect(score({ distanceKm: 3.3, ratingAvg: 4.2 })).toBe(
    score({ distanceKm: 3.3, ratingAvg: 4.2 }),
  );
});

let n = 0;
const row = (
  status: Rankable['status'],
  change: Partial<MatchInput> = {},
  appliedAt = '2026-12-08T08:00:00.000Z',
  id = `id-${++n}`,
): Rankable => ({
  application_id: id,
  status,
  applied_at: appliedAt,
  match: { ...base, ...change },
});
const ids = (rows: Rankable[]) => rows.map((r) => r.application_id);

test('pending by score, then hired, then rejected, then closed; withdrawn dropped', () => {
  const rows = [
    row('closed', {}, '2026-12-08T00:00:00.000Z', 'closed'),
    row('rejected', {}, '2026-12-08T01:00:00.000Z', 'rej'),
    row('hired', {}, '2026-12-08T01:00:00.000Z', 'hired'),
    row('pending', { distanceKm: 8 }, undefined, 'far'),
    row('pending', {}, undefined, 'near'),
    row('withdrawn', {}, undefined, 'gone'),
  ];
  expect(ids(rankApplicants(rows))).toEqual(['near', 'far', 'hired', 'rej', 'closed']);
});

test('ties break by applied_at, then application id', () => {
  const rows = [
    row('pending', {}, '2026-12-08T09:00:00.000Z', 'b'),
    row('pending', {}, '2026-12-08T08:00:00.000Z', 'c'),
    row('pending', {}, '2026-12-08T08:00:00.000Z', 'a'),
  ];
  expect(ids(rankApplicants(rows))).toEqual(['a', 'c', 'b']);
  expect(ids(rankApplicants([...rows].reverse()))).toEqual(['a', 'c', 'b']);
});

const veterans = (count: number) =>
  Array.from({ length: count }, (_, i) => row('pending', { distanceKm: i }, undefined, `v${i}`));

test('newcomer rule: the best newcomer at position seven moves to position five', () => {
  const rows = [
    ...veterans(6),
    row('pending', { jobsCompleted: 0, distanceKm: 9 }, undefined, 'new'),
    row('pending', { jobsCompleted: 0, distanceKm: 9.5 }, undefined, 'new2'),
  ];
  expect(ids(rankApplicants(rows))).toEqual(['v0', 'v1', 'v2', 'v3', 'new', 'v4', 'v5', 'new2']);
});

test('newcomer rule: unchanged when one is already in the first five, or fewer than five are pending', () => {
  const inTop = [
    ...veterans(4),
    row('pending', { jobsCompleted: 0, distanceKm: 9 }, undefined, 'new'),
  ];
  expect(ids(rankApplicants(inTop))).toEqual(['v0', 'v1', 'v2', 'v3', 'new']);
  const few = [
    ...veterans(3),
    row('pending', { jobsCompleted: 0, distanceKm: 9 }, undefined, 'new'),
  ];
  expect(ids(rankApplicants(few))).toEqual(['v0', 'v1', 'v2', 'new']);
});

test('applicant reason names the strongest component, and a newcomer as new', () => {
  const reason = (change: Partial<MatchInput>) => applicantRulesReason({ ...base, maxDistanceKm: 25, ...change });
  expect(reason({ distanceKm: 0.04, ratingAvg: 3, jobsCompleted: 1 }))
    .toEqual({ source: 'rules', code: 'close_by', params: { distance_m: 0 } });
  expect(reason({ distanceKm: 24, ratingAvg: 4.8, jobsCompleted: 1 }))
    .toEqual({ source: 'rules', code: 'well_rated', params: { rating: 4.8 } });
  expect(reason({ distanceKm: 24, ratingAvg: 3, jobsCompleted: 30 }))
    .toEqual({ source: 'rules', code: 'experienced', params: { count: 30 } });
  expect(reason({ distanceKm: 0, ratingAvg: 5, jobsCompleted: 0 }))
    .toEqual({ source: 'rules', code: 'new_worker', params: {} });
  expect(reason({ distanceKm: null, ratingAvg: null, jobsCompleted: 2 })).toMatchObject({ code: 'experienced' });
});

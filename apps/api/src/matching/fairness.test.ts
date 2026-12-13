import { MATCH_NEWCOMER_WINDOW } from '@jeeker/shared';
import { expect, test } from 'vitest';

import { FakeAiAdapter } from '../adapters/ai.fake';
import { JobService } from '../jobs/job.service';
import type { JobApplicantRow } from '../jobs/job.repository';

import { rankApplicants, scoreMatch, type MatchInput } from './score';

// FR-26 fairness checks over a fixed dataset: ten experienced workers and three newcomers.
const monday = new Date('2026-12-14T08:00:00+02:00');
const match = (change: Partial<MatchInput>): MatchInput => ({
  sameCategory: true, distanceKm: 3, maxDistanceKm: 25, availableDays: ['mon'], jobStartsAt: monday,
  ratingAvg: 4.5, categoryAverageRating: null, jobsCompleted: 20, cancellations: 0, ...change,
});

const people: [string, Partial<MatchInput>][] = [
  ...Array.from({ length: 10 }, (_, i): [string, Partial<MatchInput>] =>
    [`old${i}`, { distanceKm: 1 + i, ratingAvg: 4.9 - i / 10, jobsCompleted: 40 - i }]),
  ['new0', { distanceKm: 20, ratingAvg: null, jobsCompleted: 0 }],
  ['new1', { distanceKm: 2, ratingAvg: null, jobsCompleted: 0 }],
  ['new2', { distanceKm: 24, ratingAvg: null, jobsCompleted: 0, cancellations: 1 }],
];

/** Fields a person could be judged on. They must never reach scoring or the AI. */
const profile = (name: string, variant: number) => ({
  first_name: variant ? `Other${name}` : name, photo_path: variant ? 'p/other.jpg' : null,
  gender: variant ? 'f' : 'm', age: variant ? 19 : 45,
});

function rows(variant = 0): JobApplicantRow[] {
  return people.map(([name, change], i) => ({
    application_id: `a-${name}`, status: 'pending', shortlisted: false, note: null,
    applied_at: `2026-12-10T08:${String(i).padStart(2, '0')}:00.000Z`,
    worker: { id: name, id_verified: true, ...profile(name, variant) },
    offering: { rate_cents: null, currency: 'ZAR', jobs_completed: change.jobsCompleted ?? 20, rating_avg: change.ratingAvg ?? 4.5 },
    category_name: 'Event setup', match: match(change),
  }));
}

const order = (list: JobApplicantRow[]) => rankApplicants(list).map((row) => row.application_id);

test('a lone newcomer is never ranked last and lands inside the first five, however weak', () => {
  const experienced = rows().filter((row) => row.match.jobsCompleted > 0);
  for (const newcomer of rows().filter((row) => row.match.jobsCompleted === 0)) {
    const ranked = order([...experienced, newcomer]);
    expect(ranked.at(-1), newcomer.application_id).not.toBe(newcomer.application_id);
    expect(ranked.indexOf(newcomer.application_id)).toBeLessThan(MATCH_NEWCOMER_WINDOW);
  }
});

test('with several newcomers the best-scored one is lifted to fifth place', () => {
  const ranked = order(rows());
  expect(ranked.slice(0, MATCH_NEWCOMER_WINDOW).filter((id) => id.startsWith('a-new'))).toEqual(['a-new1']);
  expect(ranked[MATCH_NEWCOMER_WINDOW - 1]).toBe('a-new1');
});

test('ranking ignores name, photo, gender and age', () => {
  const [a, b] = [rows(0), rows(1)];
  expect(order(b)).toEqual(order(a));
  expect(scoreMatch(a[0]!.match)).toBe(scoreMatch(b[0]!.match));
  expect(Object.keys(match({})).sort()).toEqual([
    'availableDays', 'cancellations', 'categoryAverageRating', 'distanceKm', 'jobStartsAt',
    'jobsCompleted', 'maxDistanceKm', 'ratingAvg', 'sameCategory',
  ]);
});

test('the order is the same with the AI on, off or failing', async () => {
  const base = rows();
  const ranked = rankApplicants(base);
  const off = await new JobService().applicantReasons('client', ranked);
  const fake = new FakeAiAdapter();
  const on = await new JobService(undefined, fake).applicantReasons('client', ranked);
  const failing = await new JobService(undefined, {
    ...fake, applicantReasons: async () => { throw new Error('down'); },
  } as never).applicantReasons('client', ranked);
  for (const reasons of [off, on, failing]) expect(reasons).toHaveLength(ranked.length);
  expect(failing).toEqual(off);
  expect(order(base)).toEqual(ranked.map((row) => row.application_id)); // reasons do not touch the order
  // The AI saw only the pending applicants' plain facts, in rank order.
  expect(fake.applicantCalls[0]!.applicants.map(({ id }) => id)).toEqual(ranked.slice(0, 10).map((row) => row.application_id));
});

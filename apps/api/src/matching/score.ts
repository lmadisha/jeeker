import {
  MATCH_DEFAULT_RATING,
  MATCH_EXPERIENCE_SCALE,
  MATCH_NEWCOMER_WINDOW,
  MATCH_TIME_ZONE,
  MATCH_WEIGHTS,
  REASON_WELL_RATED,
  type ApplicantReason,
} from '@jeeker/shared';

/** Plain facts about one offering against one job. No name, photo, gender or age (NFR-12). */
export interface MatchInput {
  sameCategory: boolean;
  distanceKm: number | null;
  maxDistanceKm: number;
  /** Lower-case three-letter weekdays: mon, tue, wed, thu, fri, sat, sun. */
  availableDays: string[];
  jobStartsAt: Date;
  ratingAvg: number | null;
  categoryAverageRating: number | null;
  jobsCompleted: number;
  cancellations: number;
}

const weekdayFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  timeZone: MATCH_TIME_ZONE,
});

/** Score from 0 to 1. Pure arithmetic, no language model. */
export function scoreMatch(input: MatchInput): number {
  const {
    sameCategory,
    distanceKm,
    maxDistanceKm,
    availableDays,
    jobStartsAt,
    ratingAvg,
    categoryAverageRating,
    jobsCompleted,
    cancellations,
  } = input;
  // TODO(#119): category requirements are not modelled yet, so they count as met.
  if (!sameCategory || distanceKm === null || distanceKm > maxDistanceKm) return 0;
  if (!availableDays.includes(weekdayFormat.format(jobStartsAt).toLowerCase())) return 0;

  const closeness =
    maxDistanceKm > 0 ? Math.min(1, Math.max(0, 1 - distanceKm / maxDistanceKm)) : 0;
  const rating = (ratingAvg ?? categoryAverageRating ?? MATCH_DEFAULT_RATING) / 5;
  const experience = 1 - Math.exp(-jobsCompleted / MATCH_EXPERIENCE_SCALE);
  const reliability = 1 / (1 + cancellations);
  return (
    MATCH_WEIGHTS.closeness * closeness +
    MATCH_WEIGHTS.rating * rating +
    MATCH_WEIGHTS.experience * experience +
    MATCH_WEIGHTS.reliability * reliability
  );
}

/**
 * The plain-words reason for an applicant, from the strongest weighted score component.
 * A newcomer with no completed jobs is named as new, so they are shown as a fresh start.
 */
export function applicantRulesReason(match: MatchInput): ApplicantReason {
  if (match.jobsCompleted === 0) return { source: 'rules', code: 'new_worker', params: {} };
  const { distanceKm, maxDistanceKm, ratingAvg, jobsCompleted } = match;
  const closeness = distanceKm !== null && maxDistanceKm > 0 ? Math.max(0, 1 - distanceKm / maxDistanceKm) : 0;
  const parts = [
    { weight: MATCH_WEIGHTS.closeness * closeness, reason: { source: 'rules', code: 'close_by',
      params: { distance_m: Math.round((distanceKm ?? 0) * 10) * 100 } } },
    { weight: ratingAvg !== null && ratingAvg >= REASON_WELL_RATED ? MATCH_WEIGHTS.rating * (ratingAvg / 5) : 0,
      reason: { source: 'rules', code: 'well_rated', params: { rating: ratingAvg ?? 0 } } },
    { weight: MATCH_WEIGHTS.experience * (1 - Math.exp(-jobsCompleted / MATCH_EXPERIENCE_SCALE)),
      reason: { source: 'rules', code: 'experienced', params: { count: jobsCompleted } } },
  ] as const;
  return parts.reduce((best, part) => (part.weight > best.weight ? part : best)).reason;
}

export interface Rankable {
  application_id: string;
  status: 'pending' | 'hired' | 'rejected' | 'withdrawn' | 'closed';
  applied_at: string;
  match: MatchInput;
}

const byAppliedAt = (a: Rankable, b: Rankable) =>
  a.applied_at.localeCompare(b.applied_at) || a.application_id.localeCompare(b.application_id);

/**
 * Pending first by score, then hired, rejected and closed (each oldest first). Withdrawn is dropped.
 * A pending newcomer (no completed jobs) is lifted into the first five when none is there.
 */
export function rankApplicants<T extends Rankable>(rows: T[]): T[] {
  const pending = rows
    .filter((row) => row.status === 'pending')
    .map((row) => ({ row, score: scoreMatch(row.match) }))
    .sort((a, b) => b.score - a.score || byAppliedAt(a.row, b.row))
    .map(({ row }) => row);
  const isNewcomer = (row: T) => row.match.jobsCompleted === 0;
  const window = MATCH_NEWCOMER_WINDOW;
  if (pending.length >= window && !pending.slice(0, window).some(isNewcomer)) {
    const best = pending.findIndex(isNewcomer); // best-scored, since pending is sorted
    if (best >= 0) pending.splice(window - 1, 0, ...pending.splice(best, 1));
  }
  const later = (status: Rankable['status']) =>
    rows.filter((row) => row.status === status).sort(byAppliedAt);
  return [...pending, ...later('hired'), ...later('rejected'), ...later('closed')];
}

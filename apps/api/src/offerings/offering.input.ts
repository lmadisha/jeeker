import {
  JOB_CURRENCY,
  OFFERING_MAX_DISTANCE_KM,
  OFFERING_MAX_RATE_CENTS,
  WEEK_DAYS,
  type Offering,
  type OfferingInput,
} from '@jeeker/shared';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FIELDS = [
  'rate_cents',
  'currency',
  'base_location',
  'max_distance_km',
  'availability',
  'is_active',
];

export const isCategoryId = (id: string) => UUID.test(id);

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function normalizeAvailability(value: unknown): Offering['availability'] {
  const days = record(value).days;
  return { days: Array.isArray(days) ? WEEK_DAYS.filter((day) => days.includes(day)) : [] };
}

const inRange = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Math.abs(value) <= limit;

/** Returns cleaned input or the first bad field. Never echoes submitted values. */
export function parseOfferingInput(body: unknown): { input: OfferingInput } | { field: string } {
  const b = record(body);
  const unknown = Object.keys(b).find((field) => !FIELDS.includes(field));
  if (unknown !== undefined) return { field: unknown };
  const rate = b.rate_cents;
  if (
    rate !== null &&
    !(
      typeof rate === 'number' &&
      Number.isSafeInteger(rate) &&
      rate >= 1 &&
      rate <= OFFERING_MAX_RATE_CENTS
    )
  ) {
    return { field: 'rate_cents' };
  }
  if (b.currency !== JOB_CURRENCY) return { field: 'currency' };
  const loc = record(b.base_location);
  if (!inRange(loc.lat, 90) || !inRange(loc.lng, 180)) return { field: 'base_location' };
  const km = b.max_distance_km;
  if (!(
    typeof km === 'number' &&
    Number.isInteger(km) &&
    km >= 1 &&
    km <= OFFERING_MAX_DISTANCE_KM
  )) {
    return { field: 'max_distance_km' };
  }
  const days = record(b.availability).days;
  if (
    !Array.isArray(days) ||
    !days.length ||
    Object.keys(record(b.availability)).length !== 1 ||
    !days.every((d) => WEEK_DAYS.includes(d))
  ) {
    return { field: 'availability' };
  }
  if (b.is_active !== undefined && typeof b.is_active !== 'boolean') return { field: 'is_active' };
  return {
    input: {
      rate_cents: rate as number | null,
      currency: JOB_CURRENCY,
      base_location: { lat: loc.lat, lng: loc.lng },
      max_distance_km: km,
      availability: normalizeAvailability(b.availability),
      ...(b.is_active !== undefined && { is_active: b.is_active }),
    },
  };
}

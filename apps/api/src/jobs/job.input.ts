import {
  JOB_CURRENCY,
  MAX_APPLICATION_NOTE_LENGTH,
  MAX_JOB_ADDRESS_LENGTH,
  MAX_JOB_AREA_LENGTH,
  MAX_JOB_DESCRIPTION_LENGTH,
  MAX_JOB_PRICE_CENTS,
  MAX_JOB_TITLE_LENGTH,
  OPEN_JOBS_DEFAULT_LIMIT,
  OPEN_JOBS_MAX_LIMIT,
  OPEN_JOBS_MAX_DISTANCE_KM,
  OPEN_JOBS_MAX_MIN_PRICE_CENTS,
  OPEN_JOBS_MAX_QUERY_LENGTH,
  type JobInput,
} from '@jeeker/shared';

import type { JobChanges, OpenJobCursor, OpenJobPoint, OpenJobsQuery } from './job.repository';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const MAX_INT4 = 2_147_483_647;

const text = (value: unknown, max: number) => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed && trimmed.length <= max ? trimmed : null;
};
/** Date.parse rolls 30 February over to March, so check the day exists before trusting it. */
const realDay = (iso: string) => {
  const [year = 0, month = 0, day = 0] = iso.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
const instant = (value: unknown) =>
  typeof value === 'string' && ISO_INSTANT.test(value) && realDay(value) ? Date.parse(value) : NaN;

const inRange = (value: unknown, limit: number) => typeof value === 'number' && Math.abs(value) <= limit;

const editable = {
  title: (value: unknown) => text(value, MAX_JOB_TITLE_LENGTH),
  description: (value: unknown) => text(value, MAX_JOB_DESCRIPTION_LENGTH),
  starts_at: (value: unknown, now: number) => {
    const time = instant(value);
    return time > now ? new Date(time).toISOString() : null;
  },
  location: (value: unknown) => {
    const loc = record(value);
    return inRange(loc.lat, 90) && inRange(loc.lng, 180) ? { lat: loc.lat as number, lng: loc.lng as number } : null;
  },
  address: (value: unknown) => text(value, MAX_JOB_ADDRESS_LENGTH),
  area: (value: unknown) => {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return Array.from(trimmed).length <= MAX_JOB_AREA_LENGTH ? trimmed || null : undefined;
  },
  applicant_cap: (value: unknown): number | null | undefined =>
    value === null ? null : editable.workers_needed(value) ?? undefined,
  price_cents: (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_JOB_PRICE_CENTS ? value : null,
  workers_needed: (value: unknown) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_INT4 ? value : null,
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Returns cleaned input or the first bad field. Never echoes submitted values. */
export function parseJobInput(body: unknown, now: number): { input: Omit<JobInput, 'area'> & { area: string | null } } | { field: string } {
  const b = record(body);
  if (typeof b.category_id !== 'string' || !UUID.test(b.category_id)) return { field: 'category_id' };

  const title = editable.title(b.title);
  if (title === null) return { field: 'title' };
  const description = editable.description(b.description);
  if (description === null) return { field: 'description' };
  const starts_at = editable.starts_at(b.starts_at, now);
  if (starts_at === null) return { field: 'starts_at' };
  const location = editable.location(b.location);
  if (location === null) return { field: 'location' };
  const address = editable.address(b.address);
  if (address === null) return { field: 'address' };
  const area = editable.area(Object.hasOwn(b, 'area') ? b.area : '');
  if (area === undefined) return { field: 'area' };
  const price_cents = editable.price_cents(b.price_cents);
  if (price_cents === null) return { field: 'price_cents' };
  if (b.currency !== JOB_CURRENCY) return { field: 'currency' };
  const workers_needed = editable.workers_needed(b.workers_needed);
  if (workers_needed === null) return { field: 'workers_needed' };
  const applicant_cap = editable.applicant_cap(b.applicant_cap ?? null);
  if (applicant_cap === undefined || (applicant_cap !== null && applicant_cap < workers_needed)) return { field: 'applicant_cap' };
  return {
    input: {
      category_id: b.category_id.toLowerCase(), title, description, starts_at, location, address, area,
      price_cents, currency: JOB_CURRENCY, workers_needed, applicant_cap,
    },
  };
}

export function parseJobUpdate(body: unknown, now: number): { input: JobChanges } | { field: string } {
  const entries = Object.entries(record(body));
  if (entries.length === 0) return { field: 'body' };
  const input: Record<string, unknown> = {};
  for (const [field, submitted] of entries) {
    if (!Object.hasOwn(editable, field)) return { field };
    const value = editable[field as keyof JobChanges](submitted, now);
    if (value === undefined || (value === null && field !== 'area' && field !== 'applicant_cap')) return { field };
    input[field] = value;
  }
  return { input };
}

export function parseApplication(body: unknown): { note: string | null } | { field: string } {
  // readJson gives undefined for malformed or oversized JSON too, so a missing body is refused, not read as no note.
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { field: 'body' };
  const input = record(body);
  const unknown = Object.keys(input).find((field) => field !== 'note');
  if (unknown !== undefined) return { field: unknown };
  if (!Object.hasOwn(input, 'note')) return { note: null };
  if (typeof input.note !== 'string') return { field: 'note' };
  const note = input.note.trim();
  if (note.length > MAX_APPLICATION_NOTE_LENGTH) return { field: 'note' };
  return { note: note || null };
}

export function isJobId(id: string): boolean {
  return UUID.test(id);
}

function decodeOpenJobsCursor(raw: string): OpenJobCursor | null {
  if (raw.length > 200 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  const bytes = Buffer.from(raw, 'base64url');
  if (bytes.toString('base64url') !== raw) return null;
  try {
    const cursor = JSON.parse(bytes.toString('utf8')) as Partial<OpenJobCursor> | null;
    if (!cursor || typeof cursor.urgent !== 'boolean' || typeof cursor.distance_m !== 'number'
      || !Number.isFinite(cursor.distance_m) || cursor.distance_m < 0 || typeof cursor.id !== 'string'
      || !isJobId(cursor.id)) return null;
    return { urgent: cursor.urgent, distance_m: cursor.distance_m, id: cursor.id.toLowerCase() };
  } catch {
    return null;
  }
}

function queryNumber(raw: string | null): number {
  const value = raw?.trim() ?? '';
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

export function parseOpenJobPoint(params: URLSearchParams, now: number): { input: OpenJobPoint } | { field: string } {
  const lat = queryNumber(params.get('lat'));
  if (!inRange(lat, 90)) return { field: 'lat' };
  const lng = queryNumber(params.get('lng'));
  if (!inRange(lng, 180)) return { field: 'lng' };
  return { input: { lat, lng, now } };
}

export function parseOpenJobsQuery(params: URLSearchParams, now: number): { input: OpenJobsQuery } | { field: string } {
  const point = parseOpenJobPoint(params, now);
  if ('field' in point) return point;
  const q = params.get('q')?.trim() ?? '';
  if (q.length > OPEN_JOBS_MAX_QUERY_LENGTH) return { field: 'q' };
  const rawLimit = params.get('limit');
  const limit = rawLimit === null ? OPEN_JOBS_DEFAULT_LIMIT : queryNumber(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > OPEN_JOBS_MAX_LIMIT) return { field: 'limit' };
  const rawCursor = params.get('cursor');
  const cursor = rawCursor === null ? null : decodeOpenJobsCursor(rawCursor);
  if (rawCursor !== null && !cursor) return { field: 'cursor' };
  const category = params.get('category_id');
  if (category !== null && !isJobId(category)) return { field: 'category_id' };
  const distance = params.get('max_distance_km');
  const km = distance === null ? undefined : queryNumber(distance);
  if (km !== undefined && (!Number.isInteger(km) || km < 1 || km > OPEN_JOBS_MAX_DISTANCE_KM)) {
    return { field: 'max_distance_km' };
  }
  const after = params.get('starts_after');
  const before = params.get('starts_before');
  const afterTime = after === null ? undefined : instant(after);
  const beforeTime = before === null ? undefined : instant(before);
  if (afterTime !== undefined && !Number.isFinite(afterTime)) return { field: 'starts_after' };
  if (beforeTime !== undefined && (!Number.isFinite(beforeTime) || (afterTime !== undefined && afterTime >= beforeTime))) {
    return { field: 'starts_before' };
  }
  const price = params.get('min_price_cents');
  const cents = price === null ? undefined : queryNumber(price);
  if (cents !== undefined && (!Number.isInteger(cents) || cents < 0 || cents > OPEN_JOBS_MAX_MIN_PRICE_CENTS)) {
    return { field: 'min_price_cents' };
  }
  return { input: {
    ...point.input, q, limit, cursor, category_id: category?.toLowerCase(), max_distance_km: km,
    starts_after: afterTime === undefined ? undefined : new Date(afterTime).toISOString(),
    starts_before: beforeTime === undefined ? undefined : new Date(beforeTime).toISOString(),
    min_price_cents: cents,
  } };
}

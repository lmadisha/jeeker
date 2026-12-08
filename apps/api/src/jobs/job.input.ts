import {
  JOB_CURRENCY,
  MAX_JOB_ADDRESS_LENGTH,
  MAX_JOB_DESCRIPTION_LENGTH,
  MAX_JOB_PRICE_CENTS,
  MAX_JOB_TITLE_LENGTH,
  OPEN_JOBS_DEFAULT_LIMIT,
  OPEN_JOBS_MAX_LIMIT,
  OPEN_JOBS_MAX_QUERY_LENGTH,
  type JobInput,
  type JobUpdate,
} from '@jeeker/shared';

import type { OpenJobCursor, OpenJobsQuery } from './job.repository';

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
const inRange = (value: unknown, limit: number) => typeof value === 'number' && Math.abs(value) <= limit;

const editable = {
  title: (value: unknown) => text(value, MAX_JOB_TITLE_LENGTH),
  description: (value: unknown) => text(value, MAX_JOB_DESCRIPTION_LENGTH),
  starts_at: (value: unknown, now: number) => {
    const time = typeof value === 'string' && ISO_INSTANT.test(value) && realDay(value) ? Date.parse(value) : NaN;
    return time > now ? new Date(time).toISOString() : null;
  },
  location: (value: unknown) => {
    const loc = record(value);
    return inRange(loc.lat, 90) && inRange(loc.lng, 180) ? { lat: loc.lat as number, lng: loc.lng as number } : null;
  },
  address: (value: unknown) => text(value, MAX_JOB_ADDRESS_LENGTH),
  price_cents: (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_JOB_PRICE_CENTS ? value : null,
  workers_needed: (value: unknown) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_INT4 ? value : null,
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Returns cleaned input or the first bad field. Never echoes submitted values. */
export function parseJobInput(body: unknown, now: number): { input: JobInput } | { field: string } {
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
  const price_cents = editable.price_cents(b.price_cents);
  if (price_cents === null) return { field: 'price_cents' };
  if (b.currency !== JOB_CURRENCY) return { field: 'currency' };
  const workers_needed = editable.workers_needed(b.workers_needed);
  if (workers_needed === null) return { field: 'workers_needed' };
  return {
    input: {
      category_id: b.category_id.toLowerCase(), title, description, starts_at, location, address,
      price_cents, currency: JOB_CURRENCY, workers_needed,
    },
  };
}

export function parseJobUpdate(body: unknown, now: number): { input: JobUpdate } | { field: string } {
  const entries = Object.entries(record(body));
  if (entries.length === 0) return { field: 'body' };
  const input: Record<string, unknown> = {};
  for (const [field, submitted] of entries) {
    if (!Object.hasOwn(editable, field)) return { field };
    const value = editable[field as keyof JobUpdate](submitted, now);
    if (value === null) return { field };
    input[field] = value;
  }
  return { input };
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

export function parseOpenJobsQuery(params: URLSearchParams, now: number): { input: OpenJobsQuery } | { field: string } {
  const lat = queryNumber(params.get('lat'));
  if (!inRange(lat, 90)) return { field: 'lat' };
  const lng = queryNumber(params.get('lng'));
  if (!inRange(lng, 180)) return { field: 'lng' };
  const q = params.get('q')?.trim() ?? '';
  if (q.length > OPEN_JOBS_MAX_QUERY_LENGTH) return { field: 'q' };
  const rawLimit = params.get('limit');
  const limit = rawLimit === null ? OPEN_JOBS_DEFAULT_LIMIT : queryNumber(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > OPEN_JOBS_MAX_LIMIT) return { field: 'limit' };
  const rawCursor = params.get('cursor');
  const cursor = rawCursor === null ? null : decodeOpenJobsCursor(rawCursor);
  if (rawCursor !== null && !cursor) return { field: 'cursor' };
  return { input: { lat, lng, q, limit, cursor, now } };
}

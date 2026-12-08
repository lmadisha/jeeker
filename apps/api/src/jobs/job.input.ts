import {
  JOB_CURRENCY,
  MAX_JOB_ADDRESS_LENGTH,
  MAX_JOB_DESCRIPTION_LENGTH,
  MAX_JOB_PRICE_CENTS,
  MAX_JOB_TITLE_LENGTH,
  type JobInput,
} from '@jeeker/shared';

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

/**
 * Checks the body of POST /v1/jobs. Returns the clean input, or the name of the first bad field.
 * The reason never echoes the value: titles, descriptions and addresses are personal data.
 */
export function parseJobInput(body: unknown, now: number): { input: JobInput } | { field: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const loc = (b.location && typeof b.location === 'object' ? b.location : {}) as Record<string, unknown>;
  const title = text(b.title, MAX_JOB_TITLE_LENGTH);
  const description = text(b.description, MAX_JOB_DESCRIPTION_LENGTH);
  const address = text(b.address, MAX_JOB_ADDRESS_LENGTH);
  const startsAt = typeof b.starts_at === 'string' && ISO_INSTANT.test(b.starts_at) && realDay(b.starts_at) ? Date.parse(b.starts_at) : NaN;

  if (typeof b.category_id !== 'string' || !UUID.test(b.category_id)) return { field: 'category_id' };
  if (!title) return { field: 'title' };
  if (!description) return { field: 'description' };
  if (!(startsAt > now)) return { field: 'starts_at' };
  if (!inRange(loc.lat, 90) || !inRange(loc.lng, 180)) return { field: 'location' };
  if (!address) return { field: 'address' };
  const price = b.price_cents;
  if (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 1 || price > MAX_JOB_PRICE_CENTS) {
    return { field: 'price_cents' };
  }
  if (b.currency !== JOB_CURRENCY) return { field: 'currency' };
  const workers = b.workers_needed;
  if (typeof workers !== 'number' || !Number.isInteger(workers) || workers < 1 || workers > MAX_INT4) {
    return { field: 'workers_needed' };
  }
  return {
    input: {
      category_id: b.category_id.toLowerCase(),
      title,
      description,
      starts_at: new Date(startsAt).toISOString(),
      location: { lat: loc.lat as number, lng: loc.lng as number },
      address,
      price_cents: price,
      currency: JOB_CURRENCY,
      workers_needed: workers,
    },
  };
}

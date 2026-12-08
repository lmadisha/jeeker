import { FEE_RATE_BPS, JOB_CURRENCY, MAX_JOB_PRICE_CENTS } from './constants';

/** The fee the client pays on top of the price, in whole cents. Integer maths only; halves round up. */
export function feeCents(priceCents: number): number {
  return Math.floor((priceCents * FEE_RATE_BPS + 5000) / 10_000);
}

export type JobStatus = 'in_review' | 'open' | 'filled' | 'completed' | 'cancelled' | 'expired';

/** One row of GET /v1/categories. */
export interface Category {
  id: string;
  name: string;
  needs_review: boolean;
}

/** The body of POST /v1/jobs. `starts_at` is ISO 8601. */
export interface JobInput {
  category_id: string;
  title: string;
  description: string;
  starts_at: string;
  location: { lat: number; lng: number };
  address: string;
  price_cents: number;
  currency: 'ZAR';
  workers_needed: number;
}

/** The 201 body of POST /v1/jobs: the client's own job. */
export interface Job extends JobInput {
  id: string;
  status: JobStatus;
  created_at: string;
}

/** "R1,150.00" from whole cents. Integer maths only: no floats near money. */
export function formatMoney(cents: number, currency: string = JOB_CURRENCY): string {
  const whole = Math.floor(cents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ',');
  return `${currency === JOB_CURRENCY ? 'R' : `${currency} `}${whole}.${String(cents % 100).padStart(2, '0')}`;
}

/** Cents from what a person types as rands: "250" or "250.5" or "250.50". Null for anything else, zero included. */
export function randsToCents(input: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= MAX_JOB_PRICE_CENTS ? cents : null;
}

/** An ISO instant from a local date (YYYY-MM-DD) and time (HH:mm) as typed. Null when either is not a real moment. */
export function localToIso(date: string, time: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [y, mo, day, h, mi] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  const local = new Date(y, mo - 1, day, h, mi);
  const real = local.getFullYear() === y && local.getMonth() === mo - 1 && local.getDate() === day && h < 24 && mi < 60;
  return real ? local.toISOString() : null;
}

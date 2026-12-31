import { expect, test } from 'vitest';

import {
  centsToRands, feeCents, formatMoney, jobEditChanges, jobStartLabel, localToIso, myApplicationHref, offeringInputFrom, randsToCents, toggleDay,
} from '.';

test('feeCents is 15% in whole cents, halves round up', () => {
  expect(feeCents(1)).toBe(0); // 0.15
  expect(feeCents(3)).toBe(0); // 0.45
  expect(feeCents(4)).toBe(1); // 0.6
  expect(feeCents(33)).toBe(5); // 4.95
  expect(feeCents(100)).toBe(15);
  expect(feeCents(10)).toBe(2); // 1.5 rounds up
  expect(feeCents(999_999)).toBe(150_000); // 149999.85
  expect(feeCents(100_000)).toBe(15_000);
  expect(Number.isInteger(feeCents(99_999_999_999))).toBe(true);
});

test('formatMoney shows a whole amount without cents, with a thousands comma', () => {
  expect(formatMoney(0)).toBe('R0');
  expect(formatMoney(5)).toBe('R0.05');
  expect(formatMoney(17250)).toBe('R172.50');
  expect(formatMoney(25000)).toBe('R250');
  expect(formatMoney(115000)).toBe('R1,150');
  expect(formatMoney(100000000)).toBe('R1,000,000');
  expect(formatMoney(123456789)).toBe('R1,234,567.89');
  expect(formatMoney(115000, 'USD')).toBe('USD 1,150');
});

test('jobStartLabel is the short day and the local time', () => {
  expect(jobStartLabel(new Date(2026, 10, 14, 19, 0).toISOString())).toBe('Sat 14 Nov, 19:00');
  expect(jobStartLabel(new Date(2026, 11, 20, 8, 5).toISOString())).toBe('Sun 20 Dec, 08:05');
});

test('randsToCents reads rands without floats', () => {
  expect(randsToCents('250')).toBe(25000);
  expect(randsToCents('250.5')).toBe(25050);
  expect(randsToCents(' 0.07 ')).toBe(7);
  expect(randsToCents('19.99')).toBe(1999);
  for (const bad of ['', '0', '0.00', '-5', '1.234', 'abc', '1,5', '1e3']) expect(randsToCents(bad)).toBeNull();
});

test('localToIso builds an instant from a local date and time', () => {
  expect(localToIso('2030-01-02', '08:30')).toBe(new Date(2030, 0, 2, 8, 30).toISOString());
  for (const [d, t] of [['2030-02-30', '08:00'], ['2030-01-02', '25:00'], ['2030-01-02', '8:30'], ['01-02-2030', '08:00']]) {
    expect(localToIso(d!, t!)).toBeNull();
  }
});

test('offeringInputFrom turns typed rands into integer cents and keeps week order', () => {
  const draft = {
    rate: '250.5',
    lat: -33.9,
    lng: 18.4,
    km: '25',
    days: ['wed' as const, 'mon' as const],
    active: true,
  };
  expect(offeringInputFrom(draft)).toEqual({
    rate_cents: 25050,
    currency: 'ZAR',
    base_location: { lat: -33.9, lng: 18.4 },
    max_distance_km: 25,
    availability: { days: ['mon', 'wed'] },
    is_active: true,
  });
  expect(offeringInputFrom({ ...draft, rate: ' ' })?.rate_cents).toBeNull();
  for (const bad of [
    { rate: '1.234' },
    { rate: '0' },
    { rate: 'abc' },
    { km: '0' },
    { km: '101' },
    { km: '2.5' },
    { days: [] },
    { lat: undefined },
  ]) {
    expect(offeringInputFrom({ ...draft, ...bad })).toBeNull();
  }
});

test('toggleDay adds and removes, in week order', () => {
  expect(toggleDay(['fri'], 'mon')).toEqual(['mon', 'fri']);
  expect(toggleDay(['mon', 'fri'], 'mon')).toEqual(['fri']);
});

test('centsToRands round-trips with randsToCents', () => {
  for (const cents of [1, 99, 100, 15050, 20000]) expect(randsToCents(centsToRands(cents))).toBe(cents);
  expect(centsToRands(15005)).toBe('150.05');
});

test('myApplicationHref links only to a page that can open', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  const job = { id: 'j', title: 'T', starts_at: '2026-12-13T10:00:00Z', area: null };
  expect(myApplicationHref({ status: 'hired', booking_id: 'b', job }, now)).toBe('/bookings/b');
  expect(myApplicationHref({ status: 'pending', job }, now)).toBe('/browse/j');
  expect(myApplicationHref({ status: 'pending', job: { ...job, starts_at: '2026-12-11T10:00:00Z' } }, now)).toBeNull();
  expect(myApplicationHref({ status: 'rejected', job }, now)).toBeNull();
  expect(myApplicationHref({ status: 'withdrawn', job }, now)).toBeNull();
});

test('an edit sends the limit on applicants only when it changed, and null when it was removed', () => {
  const input = {
    category_id: 'c', title: 'Set out tables', description: 'Twenty tables', starts_at: '2030-01-01T08:00:00.000Z',
    location: { lat: -33.92, lng: 18.42 }, address: '1 Fictional Road', price_cents: 25000, currency: 'ZAR' as const, workers_needed: 2,
  };
  const job = { ...input, id: 'job', area: null, status: 'open' as const, created_at: input.starts_at, applicant_cap: 20 };
  expect(jobEditChanges(job, { ...input, applicant_cap: 20 })).toEqual({});
  expect(jobEditChanges(job, { ...input, applicant_cap: 25 })).toEqual({ applicant_cap: 25 });
  expect(jobEditChanges(job, { ...input, applicant_cap: null })).toEqual({ applicant_cap: null });
  expect(jobEditChanges(job, input)).toEqual({});
  expect(jobEditChanges({ ...job, applicant_cap: undefined }, { ...input, applicant_cap: null })).toEqual({});
});

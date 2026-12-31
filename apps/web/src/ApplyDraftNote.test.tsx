// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import type { OpenJobDetail } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import ApplyToJob from './ApplyToJob';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {} }), useParams: () => ({ id: 'job' }) }));
vi.mock('./session', () => ({ useSession: () => ({ token: 'token' }) }));
vi.mock('./location', () => ({ getDeviceLocation: (done: (point: { lat: number; lng: number }) => void) => done({ lat: 1, lng: 2 }) }));

const job: OpenJobDetail = {
  id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Set out tables',
  description: 'Twenty tables', starts_at: '2026-12-20T12:00:00Z', price_cents: 25000,
  currency: 'ZAR', workers_needed: 2, urgent: true, distance_m: 400, area: null,
  client_rating: null, applied: false, requirements: [],
  my_offering: { rate_cents: 10000, currency: 'ZAR', jobs_completed: 4, rating_avg: null },
};

test('Draft a note fills the empty field, marks it Suggested and sends nothing', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    const body = url.includes('/draft-note') ? { note: 'I can help with tables.', source: 'ai' }
      : url.includes('/v1/me') ? { first_name: 'Lebo' } : { job };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  try {
    await act(async () => root.render(<ApplyToJob />));
    const field = () => container.querySelector('textarea')!;
    expect(field().value).toBe('');
    await act(async () => button('Draft a note')!.click());
    expect(field().value).toBe('I can help with tables.');
    expect(container.textContent).toContain('Suggested note. Edit it before you apply.');
    expect(button('Draft a note')).toBeUndefined();
    expect(calls.filter((call) => call.startsWith('POST'))).toEqual(['POST /v1/jobs/job/draft-note']);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test.each([
  [500, 'internal_error', 'We could not draft a note.'],
  [429, 'rate_limited', "You've drafted a lot of notes. Try again later."],
])('a %i draft response keeps the field editable and shows the matching error', async (status, code, message) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string) => url.includes('/draft-note')
    ? new Response(JSON.stringify({ error: { code, message: 'x' } }), { status })
    : new Response(JSON.stringify(url.includes('/v1/me') ? { first_name: 'Lebo' } : { job }), { status: 200 }));
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ApplyToJob />));
    await act(async () => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Draft a note')!.click());
    expect(container.textContent).toContain(message);
    const field = container.querySelector('textarea')!;
    expect(field.value).toBe('');
    expect(field.disabled).toBe(false);
    expect(field.readOnly).toBe(false);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test.each(['applications_closed', 'already_applied'] as const)('a 409 draft response for %s removes Send', async (code) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string) => url.includes('/draft-note')
    ? new Response(JSON.stringify({ error: { code, message: 'x' } }), { status: 409 })
    : new Response(JSON.stringify(url.includes('/v1/me') ? { first_name: 'Lebo' } : { job }), { status: 200 }));
  const container = document.createElement('div');
  const root = createRoot(container);
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  try {
    await act(async () => root.render(<ApplyToJob />));
    await act(async () => button(en.browseJobs.draftNote)!.click());
    expect(container.textContent).toContain(en.errors[code]);
    expect(container.textContent).not.toContain(en.browseJobs.draftNoteFailed);
    expect(button(en.browseJobs.sendApplication)).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('Send is disabled and does nothing while a draft is loading', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: string[] = [];
  let finish!: () => void;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    if (url.includes('/draft-note')) {
      await new Promise<void>((resolve) => { finish = resolve; });
      return new Response(JSON.stringify({ note: 'Drafted.', source: 'template' }), { status: 200 });
    }
    return new Response(JSON.stringify(url.includes('/v1/me') ? { first_name: 'Lebo' } : { job }), { status: 200 });
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  try {
    await act(async () => root.render(<ApplyToJob />));
    await act(async () => { button('Draft a note')!.click(); });
    expect(button('Send application')!.disabled).toBe(true);
    await act(async () => { button('Send application')!.click(); });
    expect(calls.filter((call) => call.includes('/applications'))).toEqual([]);
    await act(async () => finish());
    expect(container.querySelector('textarea')!.value).toBe('Drafted.');
    expect(button('Send application')!.disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

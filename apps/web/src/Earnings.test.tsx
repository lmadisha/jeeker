// @vitest-environment jsdom

import { ApiError, getEarnings } from '@jeeker/api-client';
import type { EarningsResponse } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import Earnings, { EarningsView } from './Earnings';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(), getEarnings: vi.fn(),
}));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));

const row = (booking_id: string, extra: Partial<EarningsResponse['bookings'][number]>): EarningsResponse['bookings'][number] => ({
  booking_id, job_title: null, client_first_name: null, status: 'held', paid_cents: 0, on_its_way_cents: 0, held_cents: 0,
  updated_at: '2026-12-01T10:00:00Z', ...extra,
});

const earnings: EarningsResponse = {
  currency: 'ZAR', paid_cents: 250000, on_its_way_cents: 70000, held_cents: 123456,
  bookings: [
    row('b1', { job_title: 'Mow lawn', client_first_name: 'Sam', held_cents: 123456 }),
    row('b2', { status: 'paid', paid_cents: 250000 }),
    row('b3', { status: 'on_its_way', on_its_way_cents: 30000 }),
    row('b4', { status: 'payout_failed', on_its_way_cents: 40000 }),
  ],
};

const render = (props: Parameters<typeof EarningsView>[0]) => renderToStaticMarkup(<EarningsView {...props} />);

test('shows the three totals and a row per booking with status and amounts', () => {
  const html = render({ earnings });
  const page = document.createElement('div');
  page.innerHTML = html;
  expect(page.textContent).toContain('Sent to youR2,500On its wayR700Held for youR1,234.56');
  for (const content of ['Mow lawn', 'Client: Sam', 'Held until the job is done', 'href="/bookings/b1"', 'Job']) expect(html).toContain(content);
});

test('a row says whether its money was sent, is on its way or could not be sent', () => {
  const page = document.createElement('div');
  page.innerHTML = render({ earnings });
  const textOf = (id: string) => page.querySelector(`a[href="/bookings/${id}"]`)!.textContent;
  expect(textOf('b2')).toContain('Sent: R2,500');
  expect(textOf('b3')).toContain('On its way: R300');
  expect(textOf('b4')).toContain('Payout could not be sent');
  expect(textOf('b4')).toContain('R400');
  expect(textOf('b4')).not.toContain('On its way');
  expect(textOf('b4')).not.toContain('Sent');
  expect(page.textContent).not.toContain('Released');
});

test('shows loading, empty, offline and error states', () => {
  expect(render({})).toContain('Loading your earnings');
  expect(render({ earnings: { ...earnings, paid_cents: 0, on_its_way_cents: 0, held_cents: 0, bookings: [] } })).toContain('No earnings yet');
  expect(render({ error: 'network_error', onRetry: () => {} })).toContain('Could not connect. Check your connection and try again.');
  expect(render({ error: 'unknown', onRetry: () => {} })).toContain('Could not load your earnings');
});

test('loads the earnings for the signed-in worker', async () => {
  vi.mocked(getEarnings).mockResolvedValueOnce(earnings);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<Earnings />));
  expect(container.textContent).toMatch(/R2,500(?![.,]?\d)/);
  vi.mocked(getEarnings).mockRejectedValueOnce(new ApiError(0, 'network_error', 'offline'));
  await act(async () => root.render(<Earnings key="again" />));
  expect(container.textContent).toContain('Could not connect. Check your connection and try again.');
  act(() => root.unmount());
});

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const failedAt = '2026-12-12T08:00:00.000Z';
const refund = {
  kind: 'refund', id: 'b1', bookingId: 'b1', reference: 'b1', providerEventId: null, jobTitle: 'Mow the lawn',
  amountCents: 11500, currency: 'ZAR', reason: null, attempts: 8, errorCode: 'refund_provider_error', failedAt,
};
const payout = { ...refund, kind: 'payout', id: 'b2', bookingId: 'b2', reference: 'b2', jobTitle: 'Wash the car', amountCents: 9000 };
const charge = {
  ...refund, kind: 'unmatched_charge', id: 'u1', bookingId: null, reference: 'nobody knows this', providerEventId: 'late-1',
  jobTitle: null, amountCents: 500, reason: 'unknown_booking', errorCode: null,
};
const queues = { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0, openReports: 0 };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) => reply({ error: { code, message: 'No' } }, status);
const api = vi.fn<typeof fetch>();
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  api.mockReset();
  sessionStorage.setItem('jeeker-admin-session', 'session');
  vi.stubGlobal('fetch', api);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

async function open(...responses: (Response | Error)[]) {
  api.mockResolvedValueOnce(reply({ id: 'staff', admin_level: 'finance', suspended: false }))
    .mockResolvedValueOnce(reply({ queues, failedPayments: 3 }));
  for (const response of responses) {
    if (response instanceof Error) api.mockRejectedValueOnce(response);
    else api.mockResolvedValueOnce(response);
  }
  await act(async () => root.render(<AdminApp />));
  await click('Failed payments');
}

const buttons = (label: string) => [...container.querySelectorAll('button')].filter((button) => button.textContent === label);

async function click(label: string, index = 0) {
  const button = buttons(label)[index];
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}

const panels = () => [...container.querySelectorAll('li.console-panel')];
const facts = (panel: Element) => Object.fromEntries([...panel.querySelectorAll('dl > div')].map((row) =>
  [row.querySelector('dt')!.textContent, row.querySelector('dd')!.textContent]));
const posts = () => api.mock.calls.filter(([, init]) => init?.method === 'POST');
const keyOf = (call: Parameters<typeof fetch>) => (call[1]?.headers as Record<string, string>)['Idempotency-Key'];

test('shows each kind with its facts', async () => {
  await open(reply({ payments: [refund, payout, charge] }));
  expect(container.querySelector('h1')?.textContent).toBe('Failed payments');
  expect(panels().map((panel) => panel.querySelector('h2')?.textContent))
    .toEqual(['Refund · R115', 'Worker payout · R90', 'Payment to return · R5']);
  const when = new Date(failedAt).toLocaleString();
  expect(facts(panels()[0]!)).toEqual({
    Job: 'Mow the lawn', Booking: 'b1', Attempts: '8', 'Error code': 'refund_provider_error', 'Failed on': when,
  });
  expect(facts(panels()[1]!)).toEqual({
    Job: 'Wash the car', Booking: 'b2', Attempts: '8', 'Error code': 'refund_provider_error', 'Failed on': when,
  });
  expect(facts(panels()[2]!)).toEqual({
    Booking: 'Booking unknown', 'Payment reference': 'nobody knows this', 'Payment ID': 'late-1',
    Reason: 'We could not find the booking.', Attempts: '8', 'Failed on': when,
  });
  for (const panel of panels()) {
    const described = panel.querySelector('button')!.getAttribute('aria-describedby')!;
    expect(panel.querySelector('h2')!.id).toBe(described);
  }
});

test('one question at a time, with the right words; "Go back" sends nothing', async () => {
  await open(reply({ payments: [refund, payout, charge] }));
  await click('Send again', 1);
  expect(panels()[1]!.textContent).toContain('Send this payout of R90 again?');
  expect(panels()[1]!.textContent)
    .toContain('The amount and the person receiving it will stay the same. Go back if someone has already paid it by hand.');
  await click('Send again', 1);
  expect(panels()[2]!.textContent).toContain('Send this refund of R5 again?');
  expect(buttons('Yes, send again')).toHaveLength(1);
  await click('Go back');
  expect(buttons('Yes, send again')).toHaveLength(0);
  expect(buttons('Send again')).toHaveLength(3);
  expect(posts()).toHaveLength(0);
});

test('the keyboard goes to "Go back", which reads out the question, and returns to the button', async () => {
  await open(reply({ payments: [refund, payout] }));
  expect(document.activeElement).toBe(document.body);
  await click('Send again', 1);
  const back = document.activeElement!;
  expect(back.textContent).toBe('Go back');
  expect(document.getElementById(back.getAttribute('aria-describedby')!)?.textContent)
    .toMatch(/^Send this payout of R90 again\?.*already paid it by hand\.$/);
  await click('Go back');
  expect(document.activeElement).toBe(buttons('Send again')[1]);
});

test.each([['an empty body', ''], ['a page', '<!doctype html>'], ['another answer', '{"queued":"false"}']])(
  'a 200 with %s is no confirmation: the question and the key stay', async (_, body) => {
    await open(reply({ payments: [refund] }), new Response(body), reply({ queued: true }), reply({ payments: [] }));
    await click('Send again');
    await click('Yes, send again');
    expect(panels()[0]!.querySelector('[role=alert]')?.textContent).toBe('We could not confirm your request. Try again.');
    await click('Yes, send again');
    expect(keyOf(posts()[1]!)).toBe(keyOf(posts()[0]!));
    expect(container.textContent).toContain('We will try to send it again.');
  },
);

test('a lost connection keeps the question and the key; success reloads the list', async () => {
  await open(reply({ payments: [refund, payout] }), new TypeError('Offline'), reply({ queued: true }), reply({ payments: [payout] }));
  await click('Send again');
  await click('Yes, send again');
  expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
  await click('Yes, send again');
  const [first, second] = posts();
  expect(first![0]).toBe('/v1/admin/failed-payments/refund/b1/retry');
  expect(first![1]?.body).toBeUndefined();
  expect(keyOf(first!)).toBeTruthy();
  expect(keyOf(second!)).toBe(keyOf(first!));
  expect([...container.querySelectorAll('[role=status]')].map((node) => node.textContent))
    .toContain('We will try to send it again. This can take a minute.');
  expect(panels()).toHaveLength(1);
  expect(buttons('Yes, send again')).toHaveLength(0);
});

test('two clicks at once send one request, and both buttons wait', async () => {
  await open(reply({ payments: [refund] }));
  api.mockImplementation(() => new Promise(() => {}));
  await click('Send again');
  const confirm = buttons('Yes, send again')[0]!;
  await act(async () => { confirm.click(); confirm.click(); });
  expect(posts()).toHaveLength(1);
  expect(confirm.disabled).toBe(true);
  expect(buttons('Go back')[0]!.disabled).toBe(true);
  expect(container.textContent).toContain('Saving your request…');
});

test.each([[409, 'not_failed'], [404, 'not_found']])('%i %s reloads the list and says it changed', async (status, code) => {
  await open(reply({ payments: [refund] }), failure(status, code), reply({ payments: [] }));
  await click('Send again');
  await click('Yes, send again');
  expect(container.textContent).toContain('This payment has already changed. Check the list below.');
  expect(container.textContent).toContain('No failed payments.');
  expect(panels()).toHaveLength(0);
});

test.each([
  [403, 'forbidden', 'Your staff account cannot send this payment again.'],
  [500, 'internal_error', 'We could not confirm your request. Try again.'],
])('%i shows an alert in the question', async (status, code, text) => {
  await open(reply({ payments: [refund] }), failure(status, code));
  await click('Send again');
  await click('Yes, send again');
  expect(panels()[0]!.querySelector('[role=alert]')?.textContent).toBe(text);
});

test('an ended session leaves the console', async () => {
  await open(reply({ payments: [refund] }), failure(401, 'unauthenticated'));
  await click('Send again');
  await click('Yes, send again');
  expect(container.querySelector('input[type="tel"]')).toBeTruthy();
});

test('an empty list can be checked again, and going back reloads the overview', async () => {
  await open(reply({ payments: [] }), reply({ payments: [refund] }), reply({ queues, failedPayments: 1 }));
  expect(container.textContent).toContain('No failed payments.');
  await click('Check again');
  expect(panels()).toHaveLength(1);
  await click('Back to overview');
  expect(api.mock.calls.at(-1)?.[0]).toBe('/v1/admin/overview');
  expect(container.querySelector('[role=alert]')?.textContent).toBe('1');
});

test.each([
  [new TypeError('Offline'), 'Could not connect. Check your connection and try again.'],
  [failure(500, 'internal_error'), 'No'],
  [failure(403, 'forbidden'), 'No'],
])('a list that does not load says why', async (response, text) => {
  await open(response);
  expect(container.querySelector('[role=alert]')?.textContent).toContain(text);
});

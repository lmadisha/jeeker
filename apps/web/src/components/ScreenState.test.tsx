// @vitest-environment jsdom

import { accountPrerequisite, ApiError, getMe, requestState } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { ConnectionNotice, EmptyState, ErrorState, LoadingState, NotAllowedState, OfflineState, RequestState } from './ScreenState';

test('renders each state and routes recovery actions', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const retry = vi.fn();
  await act(() => root.render(<>
    <LoadingState label="Loading jobs" />
    <EmptyState message="No jobs" action={<a href="/browse">Browse</a>} />
    <OfflineState retry={retry} />
    <ErrorState message="The job service is busy." retry={retry} />
    <NotAllowedState message="Verify your identity." href="/verify-id" label={en.notVerified.action} />
  </>));
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Loading jobs');
  expect(container.querySelector('[aria-busy="true"]')?.children).toHaveLength(3);
  expect(container.querySelector('[href="/browse"]')?.textContent).toBe('Browse');
  expect(container.textContent).toContain(en.screenState.offline);
  expect(container.textContent).toContain('The job service is busy.');
  expect(container.querySelector('[href="/verify-id"]')?.textContent).toBe(en.notVerified.action);
  await act(() => container.querySelectorAll('button').forEach((button) => button.click()));
  expect(retry.mock.calls).toEqual([[], []]);
  await act(() => root.unmount());
});

test('classifies read states and keeps API messages and eligibility details', async () => {
  expect(requestState({ loading: true })).toBe('loading');
  expect(requestState({ empty: true })).toBe('empty');
  expect(requestState({})).toBe('ready');
  expect(requestState({ error: new ApiError(0, 'network_error', 'Unavailable') })).toBe('offline');
  expect(requestState({ error: new ApiError(503, 'jobs_unavailable', 'Try later') })).toBe('error');
  const refusal = new ApiError(403, 'id_not_verified', 'Verify your ID to continue.', {
    permission: 'bookings.view', level_required: 2,
  });
  expect(requestState({ error: refusal })).toBe('notAllowed');
  expect(accountPrerequisite(refusal)).toBe('verifyId');
  expect(accountPrerequisite(new ApiError(403, 'permission_denied', 'Access refused', refusal.details))).toBeUndefined();

  const container = document.createElement('div');
  const root = createRoot(container);
  await act(() => root.render(<RequestState error={refusal} retry={() => {}} />));
  expect(container.textContent).toContain(en.notVerified.body);
  expect(container.querySelector('[href="/verify-id"]')).not.toBeNull();
  await act(() => root.unmount());
});

test('responds to browser offline and online events', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(() => root.render(<ConnectionNotice />));
  expect(container.textContent).toBe('');
  online.mockReturnValue(false);
  await act(() => window.dispatchEvent(new Event('offline')));
  expect(container.textContent).toContain(en.screenState.offlineBanner);
  online.mockReturnValue(true);
  await act(() => window.dispatchEvent(new Event('online')));
  expect(container.textContent).toBe('');
  await act(() => root.unmount());
  online.mockRestore();
});

test('shows an API connection failure and clears it after an HTTP response', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError('Connection failed'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Service busy' } }), { status: 503 }));
  const client = { baseUrl: 'http://localhost', getToken: () => null, fetch };
  await act(() => root.render(<ConnectionNotice />));
  await act(async () => {
    await expect(getMe(client)).rejects.toMatchObject({ status: 0 });
  });
  expect(container.textContent).toContain(en.screenState.offlineBanner);
  await act(async () => {
    await expect(getMe(client)).rejects.toMatchObject({ status: 503 });
  });
  expect(container.textContent).toBe('');
  await act(() => root.unmount());
});

test('a refusal for too many requests shows our own text', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(() => root.render(<RequestState error={new ApiError(429, 'rate_limited', 'Too many changes.')} retry={() => {}} />));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(en.errors.rate_limited);
  await act(() => root.unmount());
});

// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, test, vi } from 'vitest';

import ApplyToJob from './ApplyToJob';
import BrowseJobDetail from './BrowseJobDetail';
import BrowseJobs from './BrowseJobs';
import { ConnectionNotice } from './components/ScreenState';
import ForYou from './ForYou';
import { getDeviceLocation } from './location';
import { MyOfferingsPage } from './Offerings';
import { SessionProvider } from './session';
import { Button } from './signin/ui';
import { clearToken, offlineStorage, writeToken } from './token-storage';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'tables' }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./location', () => ({ getDeviceLocation: vi.fn((load: (point: { lat: number; lng: number } | null) => void) => load({ lat: 1, lng: 2 })) }));

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));

test.each([
  { name: 'For you', List: ForYou, title: 'Set out tables' },
  { name: 'My Offerings', List: MyOfferingsPage, title: 'Garden help' },
])('reopens a loaded $name list offline with the banner and an explained, disabled write', async ({ List, title }) => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const send = vi.fn();
  const paymentButton = () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Release payment');
  const job = {
    id: 'tables', category_id: 'event', category_name: 'Event setup', title: 'Set out tables',
    description: 'Twenty tables', starts_at: '2026-12-20T12:00:00Z', currency: 'ZAR',
    price_cents: 25000, workers_needed: 2, urgent: false, distance_m: 1200, area: null,
    reason: { source: 'rules', code: 'near_you', params: { distance_m: 1200 } },
  };
  const offering = {
    id: 'offering', category_id: 'garden', category_name: 'Garden help', rate_cents: null, is_active: true,
  };
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(
    url.endsWith('/v1/me/offerings') ? { offerings: [offering] } : { jobs: [job] },
  )));
  vi.stubGlobal('fetch', fetch);
  writeToken('worker-session');
  function screen(showList: boolean) {
    return <SessionProvider>
      <ConnectionNotice />
      {showList && <List />}
      <Button action="write" label="Release payment" onClick={send} />
    </SessionProvider>;
  }

  try {
    await act(() => root.render(screen(true)));
    expect(container.textContent).toContain(title);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain(en.screenState.offlineBanner);
    await act(() => root.render(screen(false)));
    expect(container.textContent).not.toContain(title);
    online.mockReturnValue(false);
    await act(() => window.dispatchEvent(new Event('offline')));
    await act(() => root.render(screen(true)));

    expect(container.textContent).toContain(title);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(en.screenState.offlineBanner);
    expect(fetch).toHaveBeenCalledTimes(1);
    const button = paymentButton()!;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(container.querySelector(`[id="${button.getAttribute('aria-describedby')}"]`)?.textContent).toBe(en.screenState.offlineWrite);
    button.click();
    expect(send).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    await act(() => window.dispatchEvent(new Event('online')));
    expect(paymentButton()?.disabled).toBe(false);
  } finally {
    await act(() => root.unmount());
    online.mockRestore();
    vi.unstubAllGlobals();
    clearToken();
    offlineStorage.clear();
  }
});

test('reopens the Browse cards and the visited job detail independently while offline', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const card = {
    id: 'tables', category_name: 'Events', title: 'Set out tables',
    starts_at: '2026-12-20T12:00:00Z', currency: 'ZAR', price_cents: 25000,
    urgent: false, distance_m: 1200,
  };
  const detail = {
    ...card, description: 'Set out twenty numbered tables.', workers_needed: 2,
    client_rating: null, applied: false, requirements: [],
  };
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(
    new URL(url).pathname.endsWith('/tables')
      ? { job: detail }
      : { jobs: [card], next_cursor: 'another-page' },
  )));
  vi.stubGlobal('fetch', fetch);
  writeToken('worker-session');

  const screen = (showDetail: boolean) => (
    <SessionProvider>
      <ConnectionNotice />
      {showDetail ? <BrowseJobDetail /> : <BrowseJobs />}
    </SessionProvider>
  );

  try {
    await act(() => root.render(screen(false)));
    expect(container.querySelector('a[href="/browse/tables"]')?.textContent).toContain(card.title);
    expect(container.textContent).toContain(en.browseJobs.loadMore);
    expect(container.textContent).not.toContain(detail.description);
    expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('view'))).toEqual(['card']);

    await act(() => root.render(screen(true)));
    expect(container.textContent).toContain(detail.description);
    expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('view'))).toEqual(['card', null]);

    online.mockReturnValue(false);
    await act(() => window.dispatchEvent(new Event('offline')));
    await act(() => root.render(screen(false)));
    expect(container.querySelector('a[href="/browse/tables"]')?.textContent).toContain(card.title);
    expect(container.textContent).toContain(en.screenState.offlineBanner);
    expect(container.textContent).not.toContain(en.browseJobs.loadMore);
    expect(container.textContent).not.toContain(detail.description);

    await act(() => root.render(screen(true)));
    expect(container.textContent).toContain(detail.description);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    await act(() => root.unmount());
    online.mockRestore();
    vi.unstubAllGlobals();
    clearToken();
    offlineStorage.clear();
  }
});

test('rechecks repeated location denials and then loads live or saved Browse cards', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const locate = vi.mocked(getDeviceLocation);
  locate.mockImplementationOnce((done) => done(null))
    .mockImplementationOnce((done) => done(null))
    .mockImplementationOnce((done) => done({ lat: -26, lng: 28 }))
    .mockImplementationOnce((done) => done(null));
  const card = {
    id: 'tables', category_name: 'Events', title: 'Set out tables',
    starts_at: '2026-12-20T12:00:00Z', currency: 'ZAR', price_cents: 25000,
    urgent: false, distance_m: 1200,
  };
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(
    url.endsWith('/v1/me') ? {} : { jobs: [card], next_cursor: 'another-page' },
  )));
  vi.stubGlobal('fetch', fetch);
  writeToken('worker-session');

  const render = (showBrowse: boolean) => act(() => root.render(
    <SessionProvider>{showBrowse && <BrowseJobs />}</SessionProvider>,
  ));
  const retry = () => act(async () => [...container.querySelectorAll('button')]
    .find((button) => button.textContent === en.screenState.checkAgain)!.click());

  try {
    await render(true);
    expect(container.textContent).toContain(en.browseJobs.locationError);
    await retry();
    expect(container.textContent).toContain(en.browseJobs.locationError);
    expect(fetch).toHaveBeenCalledTimes(2);
    await retry();
    expect(container.textContent).toContain(card.title);
    expect(container.textContent).toContain(en.browseJobs.loadMore);

    await render(false);
    await render(true);
    expect(container.textContent).toContain(en.browseJobs.locationError);
    online.mockReturnValue(false);
    await act(() => window.dispatchEvent(new Event('offline')));
    await retry();
    expect(container.textContent).toContain(card.title);
    expect(container.textContent).not.toContain(en.browseJobs.loadMore);
    expect(locate).toHaveBeenCalledTimes(4);
    expect(fetch).toHaveBeenCalledTimes(4);
  } finally {
    await act(() => root.unmount());
    locate.mockReset();
    online.mockRestore();
    vi.unstubAllGlobals();
    clearToken();
    offlineStorage.clear();
  }
});

test.each(['accepted', 'refused'])('restores a flight-mode application, replays once, and reports it as %s', async (outcome) => {
  const container = document.createElement('div');
  let root = createRoot(container);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const job = {
    id: 'tables', title: 'Set out tables', price_cents: 25000, currency: 'ZAR', starts_at: '2026-12-20T12:00:00Z',
    applied: false, my_offering: { rate_cents: null, jobs_completed: 0, rating_avg: null }, requirements: [],
  };
  const fetch = vi.fn(async (url: string, init: { method: string; headers: Record<string, string> }) => {
    if (url.endsWith('/applications') && init.method === 'POST') {
      return outcome === 'accepted'
        ? new Response(JSON.stringify({ application: { id: 'application' } }), { status: 201 })
        : new Response(JSON.stringify({ error: { code: 'job_not_open' } }), { status: 409 });
    }
    if (url.endsWith('/me')) return new Response(JSON.stringify({ id: 'worker' }));
    return new Response(JSON.stringify({ job }));
  });
  vi.stubGlobal('fetch', fetch);
  writeToken('worker-session');

  try {
    await act(() => root.render(<SessionProvider><ConnectionNotice /><ApplyToJob /></SessionProvider>));
    expect(container.textContent).toContain(job.title);
    online.mockReturnValue(false);
    await act(() => window.dispatchEvent(new Event('offline')));
    const send = [...container.querySelectorAll('button')].find((button) => button.textContent === en.browseJobs.sendApplication);
    expect(send?.disabled).toBe(false);
    await act(() => send?.click());
    expect(container.textContent).toContain(en.offlineQueue.applicationWaiting);
    expect(fetch.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(0);

    await act(() => root.unmount());
    root = createRoot(container);
    await act(() => root.render(<SessionProvider><ConnectionNotice /><ApplyToJob /></SessionProvider>));
    expect(container.textContent).toContain(en.offlineQueue.applicationWaiting);

    online.mockReturnValue(true);
    await act(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    expect(fetch.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1);
    expect(container.textContent).not.toContain(en.offlineQueue.applicationWaiting);
    if (outcome === 'accepted') {
      expect(container.textContent).toContain(en.browseJobs.applicationSent);
    } else {
      expect(container.textContent).toContain(en.offlineQueue.apply);
      expect(container.textContent).toContain(en.browseJobs.notOpen);
      const dismiss = [...container.querySelectorAll('button')].find((button) => button.textContent === en.offlineQueue.dismiss);
      await act(() => dismiss?.click());
      expect(container.textContent).not.toContain(en.offlineQueue.apply);
    }
  } finally {
    await act(() => root.unmount());
    online.mockRestore();
    vi.unstubAllGlobals();
    localStorage.clear();
    offlineStorage.clear();
  }
});

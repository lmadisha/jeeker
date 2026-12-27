// @vitest-environment jsdom

import type { WorkerProfile } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

// MeProvider reads the path, and its poll stays off so that the account request is the first fetch.
vi.mock('next/navigation', () => ({ usePathname: () => '/profile' }));
vi.mock('./useChatVisible', () => ({ useChatVisible: () => false }));

import MyProfilePage, { MyProfileView, profilePrompts } from './MyProfile';
import { MeProvider } from './me';
import { SessionProvider } from './session';
import { clearToken, writeToken } from './token-storage';
import { ProfileBody } from './WorkerProfile';

const offering = {
  category_id: 'cat',
  category_name: 'Gardening',
  rate_cents: 15000,
  currency: 'ZAR',
  jobs_completed: 3,
  rating_avg: null,
  recent_reviews: [] as WorkerProfile['offerings'][number]['recent_reviews'],
  media: [],
};
const profile: WorkerProfile = {
  id: 'worker',
  first_name: 'Sam',
  photo_url: null,
  badges: { id_verified: true },
  new_worker: false,
  offerings: [offering],
};

test('shows rate, jobs, New in place of a rating, and no reviews yet for a worker with jobs', () => {
  const html = renderToStaticMarkup(<ProfileBody result={profile} />);
  for (const label of ['Sam', 'ID verified', 'Gardening', 'Jobs completed: 3', 'New', 'No reviews yet'])
    expect(html).toContain(label);
  expect(html).toMatch(/R150(?![.,]?\d)/);
  expect(html).not.toContain('New on Jeeker');
});

test('shows the rating to one decimal and the recent reviews under the category', () => {
  const html = renderToStaticMarkup(
    <ProfileBody
      result={{
        ...profile,
        offerings: [{
          ...offering,
          rating_avg: 4,
          recent_reviews: [
            { stars: 5, comment: 'Tidy work', author_first_name: 'Lebo', created_at: '2026-12-12T08:00:00.000Z' },
            { stars: 3, comment: null, author_first_name: null, created_at: '2026-12-11T08:00:00.000Z' },
          ],
        }],
      }}
    />,
  );
  for (const label of ['Rating: 4.0', '5 stars', 'Tidy work', 'Lebo', '3 stars']) expect(html).toContain(label);
  expect(html).not.toContain('No reviews yet');
});

test('a new worker gets a note instead of empty stats', () => {
  const html = renderToStaticMarkup(
    <ProfileBody
      result={{ ...profile, new_worker: true, offerings: [{ ...offering, jobs_completed: 0 }] }}
    />,
  );
  expect(html).toContain('New on Jeeker');
  expect(html).toMatch(/R150(?![.,]?\d)/);
  expect(html).not.toContain('Jobs completed');
});

test('loading, not found and error states', () => {
  expect(renderToStaticMarkup(<ProfileBody result={undefined} />)).toContain('Loading profile');
  const missing = renderToStaticMarkup(<ProfileBody result="not_found" onRetry={() => {}} />);
  expect(missing).toContain('We could not find this profile.');
  expect(missing).not.toContain('Try again');
  expect(renderToStaticMarkup(<ProfileBody result="unknown" onRetry={() => {}} />)).toContain('Try again');
});

const account = {
  id: 'worker', types: ['worker' as const], level: 1 as const, admin_level: null, suspended: false, details_complete: true,
  permissions: {}, first_name: 'Sam', photo_url: null, email: null, email_verified: false, phone: null, pendingEmail: null,
};

test('W-09 prompts for a missing photo, category and rate, each linking to where it is fixed', () => {
  expect(profilePrompts({ ...profile, offerings: [] }).map((p) => p.href)).toEqual([
    '/basic-details',
    '/offerings/add',
  ]);
  expect(
    profilePrompts({ ...profile, photo_url: 'https://x', offerings: [{ ...offering, rate_cents: null }] }),
  ).toEqual([{ text: 'Set your rate for Gardening.', href: '/offerings/cat' }]);
  expect(profilePrompts({ ...profile, photo_url: 'https://x' })).toEqual([]);
});

test('W-09 shows the note and the edit links', () => {
  const html = renderToStaticMarkup(<MyProfileView me={account} result={profile} />);
  expect(html).toContain('This is what clients see.');
  expect(html).toContain('href="/basic-details"');
  expect(html).toContain('href="/offerings"');
  expect(html).toContain('Add a photo so clients can see who you are.');
});

test('W-09 renders the profile after retrying a failed account lookup', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/v1/me')) {
      return { ok: true, json: async () => ({ id: 'worker', types: ['worker'] }) };
    }
    if (url.endsWith('/v1/workers/worker/profile')) return { ok: true, json: async () => ({ profile }) };
    throw new Error(`Unexpected request: ${url}`);
  }).mockRejectedValueOnce(new Error('Could not reach the server')));
  writeToken('test');
  const container = document.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => root.render(<SessionProvider><MeProvider><MyProfilePage /></MeProvider></SessionProvider>));
    const retry = container.querySelector('button');
    expect(retry?.textContent).toBe('Try again');
    await act(async () => retry!.click());
    expect(container.textContent).toContain('Sam');
    expect(container.textContent).toContain('Gardening');
  } finally {
    await act(async () => root.unmount());
    clearToken();
    vi.unstubAllGlobals();
  }
});

test('S-10 and W-09 show category clips with native playback controls', () => {
  const result: WorkerProfile = {
    ...profile,
    offerings: [{ ...offering, media: [{ id: 'clip', kind: 'clip', url: 'https://example.test/clip.mp4' }] }],
  };
  for (const view of [<ProfileBody result={result} />, <MyProfileView me={account} result={result} />]) {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(view);
    const video = container.querySelector('video');
    expect(video?.getAttribute('src')).toBe('https://example.test/clip.mp4');
    expect(video?.controls).toBe(true);
    expect(video?.preload).toBe('metadata');
    expect(video?.playsInline).toBe(true);
  }
});

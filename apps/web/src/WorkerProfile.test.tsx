import type { WorkerProfile } from '@jeeker/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { MyProfileView, profilePrompts } from './MyProfile';
import { ProfileBody } from './WorkerProfile';

const offering = {
  category_id: 'cat',
  category_name: 'Gardening',
  rate_cents: 15000,
  currency: 'ZAR',
  jobs_completed: 3,
  rating_avg: null,
  reviews: [] as never[],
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
  for (const label of ['Sam', 'ID verified', 'Gardening', 'R150.00', 'Jobs completed: 3', 'New', 'No reviews yet'])
    expect(html).toContain(label);
  expect(html).not.toContain('New on Jeeker');
});

test('a new worker gets a note instead of empty stats', () => {
  const html = renderToStaticMarkup(
    <ProfileBody
      result={{ ...profile, new_worker: true, offerings: [{ ...offering, jobs_completed: 0 }] }}
    />,
  );
  expect(html).toContain('New on Jeeker');
  expect(html).toContain('R150.00');
  expect(html).not.toContain('Jobs completed');
});

test('loading, not found and error states', () => {
  expect(renderToStaticMarkup(<ProfileBody result={undefined} />)).toContain('Loading profile');
  const missing = renderToStaticMarkup(<ProfileBody result="not_found" onRetry={() => {}} />);
  expect(missing).toContain('We could not find this profile.');
  expect(missing).not.toContain('Try again');
  expect(renderToStaticMarkup(<ProfileBody result="unknown" onRetry={() => {}} />)).toContain('Try again');
});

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
  const html = renderToStaticMarkup(<MyProfileView result={profile} />);
  expect(html).toContain('This is what clients see.');
  expect(html).toContain('href="/basic-details"');
  expect(html).toContain('href="/offerings"');
  expect(html).toContain('Add a photo so clients can see who you are.');
});

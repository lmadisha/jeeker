// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import { offeringInputFrom, toggleDay, type OfferingWithMedia } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { AddCategoryView, OfferingForm, OfferingList } from './Offerings';

const noop = () => {};
const offering: OfferingWithMedia = {
  id: 'o1',
  category_id: 'mow',
  category_name: 'Mowing',
  rate_cents: 15050,
  currency: 'ZAR',
  base_location: { lat: -33.9, lng: 18.4 },
  max_distance_km: 20,
  availability: { days: ['mon', 'wed'] },
  is_active: true,
  jobs_completed: 0,
  rating_avg: null,
  media: [],
};
const client = { baseUrl: '', getToken: () => 'fixture' };
const requirements = ['First aid', 'Safety $& certificate'];
const certificates = 'Certificates needed: First aid, Safety $& certificate';
const certificateHint = 'After you save, add them under Certificates. You can apply for these jobs once they are approved.';

test('W-11 shows a saved rate in rands, pressed days and an enabled Save', () => {
  const html = renderToStaticMarkup(
    <OfferingForm
      client={client}
      categoryId="mow"
      categoryName="Mowing"
      existing={offering}
      onSaved={noop}
      onBack={noop}
    />,
  );
  expect(html).toContain('value="150.50"');
  expect(html).toMatch(/aria-pressed="true"[^>]*>Mon</);
  expect(html).toMatch(/aria-pressed="false"[^>]*>Tue</);
  expect(html).toMatch(/role="switch"[^>]*aria-checked="true"/);
  expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/);
});

test('W-11 for a new category cannot be saved until a place and a day are chosen', () => {
  const html = renderToStaticMarkup(
    <OfferingForm
      client={client}
      categoryId="mow"
      categoryName="Mowing"
      onSaved={noop}
      onBack={noop}
    />,
  );
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/);
  expect(html).not.toContain('Photos and clips');
});

test.each([
  { categoryRequirements: requirements, existing: undefined, shown: true },
  { categoryRequirements: [], existing: undefined, shown: false },
  { categoryRequirements: requirements, existing: offering, shown: false },
])('W-11 shows certificate guidance only when adding a category that requires it ($shown)', ({ categoryRequirements, existing, shown }) => {
  const html = renderToStaticMarkup(
    <OfferingForm client={client} categoryId="mow" categoryName="Mowing"
      categoryRequirements={categoryRequirements} existing={existing} onSaved={noop} onBack={noop} />,
  );
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent;
  expect(text.includes(certificates)).toBe(shown);
  expect(text.includes(certificateHint)).toBe(shown);
});

test('the rate typed in rands is sent as integer cents and days toggle in week order', () => {
  const base = {
    rate: '150.50',
    lat: -33.9,
    lng: 18.4,
    km: '20',
    days: toggleDay(toggleDay([], 'wed'), 'mon'),
    active: true,
  };
  expect(offeringInputFrom(base)).toMatchObject({
    rate_cents: 15050,
    availability: { days: ['mon', 'wed'] },
  });
  expect(
    offeringInputFrom({ ...base, days: toggleDay(base.days, 'mon') })?.availability.days,
  ).toEqual(['wed']);
});

test('the list shows each category with its rate and paused state, and an empty state', () => {
  const html = renderToStaticMarkup(
    <OfferingList
      offerings={[
        offering,
        { ...offering, id: 'o2', category_name: 'Painting', rate_cents: null, is_active: false },
      ]}
      onOpen={noop}
      onAdd={noop}
    />,
  );
  expect(html).toContain('R150.50');
  expect(html).toContain(en.offerings.rateNotSet);
  expect(html).toContain(en.offerings.paused);
  expect(
    renderToStaticMarkup(<OfferingList offerings={[]} onOpen={noop} onAdd={noop} />),
  ).toContain(en.offerings.empty);
});

test('W-10 lists the categories offered and shows an empty state', () => {
  const html = renderToStaticMarkup(
    <AddCategoryView
      categories={[
        { id: 'p', name: 'Painting', needs_review: true, requirements },
        { id: 'mow', name: 'Mowing', needs_review: false, requirements: [] },
      ]}
      onPick={noop}
      onBack={noop}
    />,
  );
  expect(html).toContain('Painting');
  expect(html).toContain(en.offerings.needsReview);
  const buttons = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('button')];
  expect(buttons[0]?.textContent).toContain(certificates);
  expect(buttons[1]?.textContent).toBe('Mowing');
  expect(
    renderToStaticMarkup(<AddCategoryView categories={[]} onPick={noop} onBack={noop} />),
  ).toContain(en.offerings.addEmpty);
});

test('W-11 shows the media limit and asks before removing an item', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const fetch = vi.fn(async () => ({ ok: true, status: 204, json: async () => null }));
  const container = document.createElement('div');
  const root = createRoot(container);
  const media = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), kind: 'photo' as const, url: 'https://example.test/photo.jpg',
  }));
  const button = (label: string) => [...container.querySelectorAll('button')]
    .find((element) => element.textContent === label)!;
  try {
    await act(async () => root.render(
      <OfferingForm client={{ ...client, fetch }} categoryId="mow" categoryName="Mowing"
        existing={{ ...offering, media }} onSaved={noop} onBack={noop} />,
    ));
    expect(container.textContent).toContain('8 of 8');
    expect(button('Add photo').disabled).toBe(true);
    await act(async () => button('Remove').click());
    expect(confirm).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => button('Remove').click());
    expect(fetch).toHaveBeenCalledWith('/v1/me/offerings/mow/media/0', expect.objectContaining({ method: 'DELETE' }));
    expect(container.textContent).toContain('7 of 8');
  } finally {
    await act(async () => root.unmount());
    confirm.mockRestore();
    vi.unstubAllGlobals();
  }
});

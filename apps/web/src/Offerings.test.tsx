import { en } from '@jeeker/i18n';
import { offeringInputFrom, toggleDay, type Offering } from '@jeeker/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { AddCategoryView, OfferingForm, OfferingList } from './Offerings';

const noop = () => {};
const offering: Offering = {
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
};
const client = { baseUrl: '', getToken: () => 'fixture' };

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
      onHome={noop}
    />,
  );
  expect(html).toContain('R150.50');
  expect(html).toContain(en.offerings.rateNotSet);
  expect(html).toContain(en.offerings.paused);
  expect(
    renderToStaticMarkup(<OfferingList offerings={[]} onOpen={noop} onAdd={noop} onHome={noop} />),
  ).toContain(en.offerings.empty);
});

test('W-10 lists the categories offered and shows an empty state', () => {
  const html = renderToStaticMarkup(
    <AddCategoryView
      categories={[{ id: 'p', name: 'Painting', needs_review: true }]}
      onPick={noop}
      onBack={noop}
    />,
  );
  expect(html).toContain('Painting');
  expect(html).toContain(en.offerings.needsReview);
  expect(
    renderToStaticMarkup(<AddCategoryView categories={[]} onPick={noop} onBack={noop} />),
  ).toContain(en.offerings.addEmpty);
});

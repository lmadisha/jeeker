import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { BasicDetailsForm } from './BasicDetails';

test('renders the fields with a native date input, themed, Continue disabled and the photo control disabled', () => {
  const html = renderToStaticMarkup(
    <BasicDetailsForm client={{ baseUrl: '', getToken: () => null }} onDone={() => {}} />,
  );
  for (const label of [en.details.title, en.details.firstName, en.details.surname, en.details.dateOfBirth]) {
    expect(html).toContain(label);
  }
  expect(html).toContain('type="date"');
  expect(html).toContain('light-dark(');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Continue<\/button>/);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Add a photo/);
});

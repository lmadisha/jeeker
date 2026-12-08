import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import RoleChoice from './RoleChoice';

test('renders both choices, themed, with Continue disabled until one is picked', () => {
  const html = renderToStaticMarkup(
    <RoleChoice client={{ baseUrl: '', getToken: () => null }} onDone={() => {}} />,
  );
  expect(html).toContain(en.roleChoiceTitle);
  expect(html).toContain(en.roleClient);
  expect(html).toContain(en.roleWorker);
  expect(html).toContain('light-dark(');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Continue<\/button>/);
});

import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import RoleChoice from './RoleChoice';

test('sizes its text in rem, with line heights in proportion', () => {
  const html = renderToStaticMarkup(
    <RoleChoice client={{ baseUrl: '', getToken: () => null }} onDone={() => {}} />,
  );
  const values = (property: string) => [...html.matchAll(new RegExp(`${property}:([^;"]+)`, 'g'))].map((match) => match[1]!);
  expect(values('line-height').filter((value) => !(Number(value) <= 2))).toEqual([]);
  expect(values('font-size').filter((value) => !value.endsWith('rem'))).toEqual([]);
});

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

import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { PostJobForm, PriceStep } from './PostJob';

const noop = () => {};

test('the price step shows the worker amount, the 15% fee and the total, from cents', () => {
  const html = renderToStaticMarkup(<PriceStep price="250" workers="2" onPrice={noop} onWorkers={noop} />);
  expect(html).toContain(en.postJob.fee);
  expect(html).toContain('R250.00');
  expect(html).toContain('R37.50');
  expect(html).toContain('R287.50');
});

test('the fee rounds half up and a price that is not a valid amount shows no total', () => {
  expect(renderToStaticMarkup(<PriceStep price="0.10" workers="1" onPrice={noop} onWorkers={noop} />)).toContain('R0.02');
  const bad = renderToStaticMarkup(<PriceStep price="abc" workers="1" onPrice={noop} onWorkers={noop} />);
  expect(bad).not.toContain(en.postJob.total);
});

test('the first step starts with loading placeholders, themed, and a disabled Next', () => {
  const html = renderToStaticMarkup(<PostJobForm client={{ baseUrl: '', getToken: () => null }} onDone={noop} />);
  expect(html).toContain(en.postJob.categoryTitle);
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('light-dark(');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Next<\/button>/);
});

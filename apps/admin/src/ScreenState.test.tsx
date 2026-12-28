// @vitest-environment jsdom

import { ApiError } from '../../../packages/api-client/src';
import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { requestFailure, RequestState } from './ScreenState';

test('a refusal for too many requests shows our own text', () => {
  const html = renderToStaticMarkup(<RequestState loading="Loading" error={new ApiError(429, 'rate_limited', 'Too many changes.')} />);
  expect(html).toContain(en.errors.rate_limited);
  expect(html).not.toContain('Too many changes.');
});

test('requestFailure tells no connection and too many requests apart from other failures', () => {
  expect(requestFailure({ status: 0 }, 'Not saved.')).toBe(en.admin.offline);
  expect(requestFailure({ status: 429 }, 'Not saved.')).toBe(en.errors.rate_limited);
  expect(requestFailure({ status: 500 }, 'Not saved.')).toBe('Not saved.');
});

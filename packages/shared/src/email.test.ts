import { expect, test } from 'vitest';

import { normaliseEmail } from './email';

test('normaliseEmail trims and lowercases a bare mailbox', () => {
  expect(normaliseEmail('  Owner.Name+jobs@Example.CO.za ')).toBe('owner.name+jobs@example.co.za');
});

test('normaliseEmail rejects anything a mailer could read as another recipient', () => {
  for (const value of [
    'first<owner@example.net>',
    '"first" <owner@example.net>',
    'owner@example.net, other@example.net',
    'owner@example.net;other@example.net',
    'first:owner@example.net;',
    'owner(comment)@example.net',
    'owner @example.net',
    'owner@exa\nmple.net',
    'owner@example..net',
    'owner@.example.net',
    'owner@example',
    'a@b@example.net',
  ]) {
    expect(normaliseEmail(value), value).toBeNull();
  }
});

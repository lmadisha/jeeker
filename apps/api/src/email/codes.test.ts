import { expect, test } from 'vitest';

import { FakeEmailAdapter } from '../adapters/email.fake';
import { EmailCodes } from './codes';

const secret = 'fixture-key-for-email-test-only-123';
const email = 'owner@example.net';
const windowMs = 600_000;

test('codes are deterministic, bound to user and address, and valid for two windows', async () => {
  let now = 2 * windowMs;
  const fake = new FakeEmailAdapter(() => {});
  const codes = new EmailCodes(fake, secret, { now: () => now });
  await codes.send('owner', email);
  await codes.send('owner', email);
  expect(fake.sent[1]).toEqual(fake.sent[0]);
  const code = fake.sent[0]!.text.match(/\b\d{6}\b/)![0];
  const otherInstance = new EmailCodes(fake, secret, { now: () => now });
  expect(await otherInstance.check('owner', email, code)).toBe(true);
  expect(await otherInstance.check('other', email, code)).toBe(false);
  expect(await otherInstance.check('owner', 'other@example.net', code)).toBe(false);
  expect(await otherInstance.check('owner', email, code.slice(1))).toBe(false);
  now -= windowMs;
  expect(await otherInstance.check('owner', email, code)).toBe(false);
  now += 2 * windowMs;
  expect(await otherInstance.check('owner', email, code)).toBe(true);
  now += windowMs;
  expect(await otherInstance.check('owner', email, code)).toBe(false);
});

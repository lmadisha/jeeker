import { expect, test } from 'vitest';

import { FakeEmailAdapter } from '../adapters/email.fake';
import { EmailCodes } from './codes';

const secret = 'fixture-key-for-email-test-only-123';
const email = 'owner@example.net';

test('codes are bound to the subject, address and send instant across instances', async () => {
  const sentAt = 1_200_000;
  const fake = new FakeEmailAdapter(() => {});
  const codes = new EmailCodes(fake, secret);
  await codes.send('owner', email, sentAt);
  const code = fake.sent[0]!.text.match(/\b\d{6}\b/)![0];
  const otherInstance = new EmailCodes(fake, secret);
  expect(await otherInstance.check('owner', email, code, sentAt)).toBe(true);
  expect(await otherInstance.check('other', email, code, sentAt)).toBe(false);
  expect(await otherInstance.check('owner', 'other@example.net', code, sentAt)).toBe(false);
  expect(await otherInstance.check('owner', email, code.slice(1), sentAt)).toBe(false);
  expect(await otherInstance.check('owner', email, code, sentAt + 30_000)).toBe(false);
});

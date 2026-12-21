import nodemailer from 'nodemailer';
import { expect, test, vi } from 'vitest';

import { createEmailAdapter } from '../adapters/email';
import { createEmailCodes } from './codes';

vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn() } }));

const env = {
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_USER: 'fixture',
  SMTP_PASS: 'fixture',
  EMAIL_FROM: 'sender@example.com',
};

test('configures the transport and sends HTML and plain text', async () => {
  const sendMail = vi.fn();
  vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);
  const adapter = createEmailAdapter(env);
  expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
    host: env.SMTP_HOST, port: 465, secure: true, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  }));
  const message = { to: 'owner@example.com', subject: 'Fixture', html: '<p>Fixture</p>', text: 'Fixture' };
  await adapter!.send(message);
  expect(sendMail).toHaveBeenCalledWith({ ...message, from: env.EMAIL_FROM });
  expect(createEmailCodes(adapter, 'short')).toBeUndefined();
  expect(createEmailCodes(adapter, undefined)).toBeUndefined();
});

test('incomplete and invalid configurations disable SMTP', () => {
  for (const key of Object.keys(env)) {
    expect(createEmailAdapter({ ...env, [key]: undefined })).toBeUndefined();
  }
  expect(createEmailAdapter({ ...env, SMTP_PORT: '0' })).toBeUndefined();
  expect(createEmailAdapter({ ...env, SMTP_SECURE: 'yes' })).toBeUndefined();
  expect(createEmailAdapter({ EMAIL_PROVIDER: 'fake' })).toBeUndefined();
});

test('requires STARTTLS for a remote relay but not for a local catcher', () => {
  createEmailAdapter({ ...env, SMTP_PORT: '587', SMTP_SECURE: 'false' });
  expect(nodemailer.createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ secure: false, requireTLS: true }));
  for (const host of ['localhost', '127.0.0.1', '::1']) {
    createEmailAdapter({ ...env, SMTP_HOST: host, SMTP_PORT: '1025', SMTP_SECURE: 'false' });
    expect(nodemailer.createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ requireTLS: false }));
  }
});

test.each([
  ['ECONNECTION', 'ECONNECTION'],
  ['ETLS_REQUIRED', 'ETLS_REQUIRED'],
  [undefined, 'Email provider request failed'],
  ['EAUTH\n', 'Email provider request failed'],
  ['A'.repeat(33), 'Email provider request failed'],
  [535, 'Email provider request failed'],
])('sanitises SMTP failures with code %s', async (code, expected) => {
  const message = { to: 'owner@example.com', subject: 'Fixture', html: '<p>Fixture</p>', text: 'Fixture' };
  const failure = Object.assign(new Error(message.to), { code, response: env.SMTP_PASS });
  const sendMail = vi.fn().mockRejectedValue(failure);
  vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);

  const error = await createEmailAdapter(env)!.send(message).catch((reason: unknown) => reason);
  expect(error).toStrictEqual(new Error(expected));
  expect(error).not.toBe(failure);
  expect(error).not.toHaveProperty('cause');
});

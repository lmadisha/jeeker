import nodemailer from 'nodemailer';
import { expect, test, vi } from 'vitest';

import { createEmailAdapter } from '../adapters/email';
import { createEmailCodes } from './codes';

vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn() } }));

const env = {
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'smtp.example.net',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_USER: 'fixture',
  SMTP_PASS: 'fixture',
  EMAIL_FROM: 'sender@example.net',
};

test('configures the transport and sends HTML and plain text', async () => {
  const sendMail = vi.fn();
  vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);
  const adapter = createEmailAdapter(env);
  expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
    host: env.SMTP_HOST, port: 465, secure: true, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  }));
  const message = { to: 'owner@example.net', subject: 'Fixture', html: '<p>Fixture</p>', text: 'Fixture' };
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
  createEmailAdapter({ ...env, SMTP_HOST: 'localhost', SMTP_PORT: '1025', SMTP_SECURE: 'false' });
  expect(nodemailer.createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ requireTLS: false }));
});

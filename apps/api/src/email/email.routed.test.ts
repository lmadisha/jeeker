import nodemailer from 'nodemailer';
import { beforeEach, expect, it, vi } from 'vitest';

import { createEmailAdapter } from '../adapters/email';
import type { EmailKind } from './templates';

vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn() } }));

const createTransport = vi.mocked(nodemailer.createTransport);
const sendMail = vi.fn();
const fetch = vi.fn<typeof globalThis.fetch>();

beforeEach(() => {
  createTransport.mockReset().mockReturnValue({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);
  sendMail.mockReset().mockResolvedValue(undefined);
  fetch.mockReset().mockResolvedValue(new Response(null, { status: 201 }));
});

const env = {
  EMAIL_PROVIDER: 'routed',
  RESEND_API_KEY: ' resend-fixture ',
  RESEND_FROM_NAME: ' Example Security ',
  RESEND_FROM_EMAIL: ' SECURITY@auth.example.com ',
  RESEND_REPLY_TO: ' SECURITY-HELP@example.com ',
  BREVO_SMTP_HOST: ' smtp.example.com ',
  BREVO_SMTP_PORT: ' 587 ',
  BREVO_SMTP_USER: ' relay@example.com ',
  BREVO_SMTP_PASS: ' smtp-fixture ',
  BREVO_FROM_NAME: ' Example Updates ',
  BREVO_FROM_EMAIL: ' UPDATES@notify.example.com ',
  BREVO_PAYMENT_NAME: ' Example Payments ',
  BREVO_PAYMENT_EMAIL: ' PAYMENTS@notify.example.com ',
  BREVO_REPLY_TO: ' SUPPORT@example.com ',
};
const message = {
  to: 'recipient@example.com',
  subject: 'Test subject',
  html: '<p>Test body</p>',
  text: 'Test body',
};

const routes: Record<EmailKind, 'resend' | 'payments' | 'updates'> = {
  email_code: 'resend',
  account_deleted: 'resend',
  account_suspended: 'resend',
  account_restored: 'resend',
  google_added: 'resend',
  google_removed: 'resend',
  payment_received: 'payments',
  payout_released: 'payments',
  refund_issued: 'payments',
  hired: 'updates',
  booking_cancelled: 'updates',
  job_marked_done: 'updates',
  job_completed: 'updates',
  dispute_opened: 'updates',
  dispute_decided: 'updates',
  report_outcome: 'updates',
  info: 'updates',
};
const cases = Object.entries(routes) as [EmailKind | undefined, (typeof routes)[EmailKind]][];
cases.push([undefined, 'updates']);

it.each(cases)('routes %s through %s with the configured sender and Reply-To', async (kind, route) => {
  await createEmailAdapter(env, undefined, fetch)!.send(message, kind);

  if (route === 'resend') {
    expect(sendMail).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledExactlyOnceWith('https://api.resend.com/emails', expect.objectContaining({
      method: 'POST',
      signal: expect.any(AbortSignal),
      headers: {
        Authorization: 'Bearer resend-fixture',
        'Content-Type': 'application/json',
      },
    }));
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({
      ...message,
      from: 'Example Security <security@auth.example.com>',
      to: [message.to],
      reply_to: 'security-help@example.com',
    });
  } else {
    expect(fetch).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledExactlyOnceWith({
      ...message,
      from: {
        name: route === 'payments' ? 'Example Payments' : 'Example Updates',
        address: `${route}@notify.example.com`,
      },
      replyTo: 'support@example.com',
    });
  }
});

it.each([
  [' 587 ', 587, false, true],
  ['465', 465, true, false],
] as const)('shares one Brevo transport on port %s', async (value, port, secure, requireTLS) => {
  const adapter = createEmailAdapter({ ...env, BREVO_SMTP_PORT: value }, undefined, fetch)!;
  await adapter.send(message, 'payment_received');
  await adapter.send(message);
  expect(createTransport).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    host: 'smtp.example.com',
    port,
    secure,
    requireTLS,
    auth: { user: 'relay@example.com', pass: 'smtp-fixture' },
  }));
  expect(sendMail).toHaveBeenCalledTimes(2);
});

it('reports the Resend status and known name only', async () => {
  fetch.mockResolvedValue(Response.json({
    name: 'validation_error',
    message: `${env.RESEND_API_KEY} ${message.to} ${message.html}`,
  }, { status: 400 }));
  await expect(createEmailAdapter(env, undefined, fetch)!.send(message, 'email_code')).rejects.toEqual(
    new Error('400 validation_error'),
  );
});

it.each([
  Response.json({ name: env.RESEND_API_KEY }, { status: 502 }),
  Response.json({ name: message.to }, { status: 502 }),
  new Response(message.html, { status: 502 }),
])('reports only the status for an unrecognised Resend error response', async (response) => {
  fetch.mockResolvedValue(response);
  await expect(createEmailAdapter(env, undefined, fetch)!.send(message, 'email_code')).rejects.toEqual(
    new Error('502'),
  );
});

it.each(Object.keys(env).filter((key) => key !== 'EMAIL_PROVIDER'))('requires %s to be non-blank', (key) => {
  expect(createEmailAdapter({ ...env, [key]: undefined }, undefined, fetch)).toBeUndefined();
  expect(createEmailAdapter({ ...env, [key]: ' \t ' }, undefined, fetch)).toBeUndefined();
  expect(createTransport).not.toHaveBeenCalled();
});

it.each(['RESEND_FROM_NAME', 'BREVO_FROM_NAME', 'BREVO_PAYMENT_NAME'])('validates %s', (key) => {
  for (const character of ['\r', '\n', '\0', '<', '>', ',', ';', ':', '@', '"']) {
    expect(createEmailAdapter({ ...env, [key]: `Example${character}` }, undefined, fetch)).toBeUndefined();
  }
  expect(createEmailAdapter({ ...env, [key]: 'Example Ltd.' }, undefined, fetch)).toBeDefined();
});

it.each(['RESEND_FROM_EMAIL', 'RESEND_REPLY_TO', 'BREVO_FROM_EMAIL', 'BREVO_PAYMENT_EMAIL', 'BREVO_REPLY_TO'])(
  'validates %s',
  (key) => {
    for (const address of ['invalid', 'Example <sender@example.com>', 'a@example.com, b@example.com', 'a@exam\nple.com']) {
      expect(createEmailAdapter({ ...env, [key]: address }, undefined, fetch)).toBeUndefined();
    }
  },
);

it.each(['0', '-1', '65536', '587.5', 'invalid'])('rejects Brevo port %s', (port) => {
  expect(createEmailAdapter({ ...env, BREVO_SMTP_PORT: port }, undefined, fetch)).toBeUndefined();
});

it('does not configure routed email with legacy variables alone', () => {
  expect(createEmailAdapter({
    EMAIL_PROVIDER: 'routed',
    RESEND_API_KEY: 'resend-fixture',
    RESEND_FROM: 'Example <security@example.com>',
    BREVO_API_KEY: 'brevo-fixture',
    BREVO_PAYMENTS_FROM: 'Example <payments@example.com>',
    BREVO_UPDATES_FROM: 'Example <updates@example.com>',
  }, undefined, fetch)).toBeUndefined();
  expect(createTransport).not.toHaveBeenCalled();
});

it.each([
  ['EAUTH', 'EAUTH'],
  ['recipient@example.com', 'Email provider request failed'],
])('sanitises Brevo SMTP failures with code %s', async (code, expected) => {
  const failure = Object.assign(new Error(message.to), { code, response: env.BREVO_SMTP_PASS });
  sendMail.mockRejectedValueOnce(failure);
  const error = await createEmailAdapter(env, undefined, fetch)!.send(message).catch((reason: unknown) => reason);
  expect(error).toStrictEqual(new Error(expected));
  expect(error).not.toBe(failure);
  expect(error).not.toHaveProperty('cause');
});

import { expect, it, vi } from 'vitest';
import { createEmailAdapter } from '../adapters/email';
import type { EmailKind } from './templates';

const env = {
  EMAIL_PROVIDER: 'routed',
  RESEND_API_KEY: 'synthetic-resend-key',
  RESEND_FROM: 'Jeeker <security@auth.example.com>',
  BREVO_API_KEY: 'synthetic-brevo-key',
  BREVO_PAYMENTS_FROM: 'Jeeker <payments@notify.example.com>',
  BREVO_UPDATES_FROM: 'Jeeker <updates@notify.example.com>',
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

it.each(cases)('routes %s through %s', async (kind, route) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 201 }));
  await createEmailAdapter(env, undefined, fetch)!.send(message, kind);

  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, options] = fetch.mock.calls[0]!;
  expect(options?.method).toBe('POST');
  expect(options?.signal).toBeInstanceOf(AbortSignal);
  if (route === 'resend') {
    expect(url).toBe('https://api.resend.com/emails');
    expect(options?.headers).toEqual({
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(options?.body))).toEqual({
      ...message,
      from: env.RESEND_FROM,
      to: [message.to],
    });
  } else {
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(options?.headers).toEqual({
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(options?.body))).toEqual({
      sender: { name: 'Jeeker', email: `${route}@notify.example.com` },
      to: [{ email: message.to }],
      subject: message.subject,
      htmlContent: message.html,
      textContent: message.text,
    });
  }
});

it.each([
  ['email_code', { name: 'validation_error' }, 'validation_error'],
  ['info', { code: 'invalid_parameter' }, 'invalid_parameter'],
] as const)('reports the %s provider status and known code only', async (kind, fields, code) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    Response.json({ ...fields, message: `${env.RESEND_API_KEY} ${env.BREVO_API_KEY} ${message.to} ${message.html}` }, { status: 400 }),
  );
  await expect(createEmailAdapter(env, undefined, fetch)!.send(message, kind)).rejects.toEqual(
    new Error(`400 ${code}`),
  );
});

it.each([
  Response.json({ name: env.RESEND_API_KEY }, { status: 502 }),
  Response.json({ name: message.to }, { status: 502 }),
  new Response(message.html, { status: 502 }),
])('reports only the status for an unrecognised error response', async (response) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  await expect(createEmailAdapter(env, undefined, fetch)!.send(message, 'email_code')).rejects.toEqual(
    new Error('502'),
  );
});

it.each(['RESEND_API_KEY', 'RESEND_FROM', 'BREVO_API_KEY', 'BREVO_PAYMENTS_FROM', 'BREVO_UPDATES_FROM'])(
  'requires %s to be set',
  (key) => {
    expect(createEmailAdapter({ ...env, [key]: undefined })).toBeUndefined();
    expect(createEmailAdapter({ ...env, [key]: ' ' })).toBeUndefined();
  },
);

it.each(['RESEND_FROM', 'BREVO_PAYMENTS_FROM', 'BREVO_UPDATES_FROM'])('validates %s', (key) => {
  for (const sender of ['invalid', '<sender@example.com>', 'Jeeker <bad>', 'Jeeker <a@example.com>, b@example.com',
    'a@example.com, b@example.com', 'a@example.com, Jeeker <b@example.com>', 'Jeeker\n <a@example.com>']) {
    expect(createEmailAdapter({ ...env, [key]: sender })).toBeUndefined();
  }
});

it('accepts bare mailboxes and normalises the addresses', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 200 }));
  const adapter = createEmailAdapter({
    ...env,
    RESEND_FROM: ' SECURITY@auth.example.com ',
    BREVO_PAYMENTS_FROM: ' PAYMENTS@notify.example.com ',
    BREVO_UPDATES_FROM: ' UPDATES@notify.example.com ',
  }, undefined, fetch)!;
  await adapter.send(message, 'email_code');
  await adapter.send(message, 'payment_received');
  await adapter.send(message);
  const bodies = fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)));
  expect(bodies[0].from).toBe('security@auth.example.com');
  expect(bodies[1].sender).toEqual({ email: 'payments@notify.example.com' });
  expect(bodies[2].sender).toEqual({ email: 'updates@notify.example.com' });
});

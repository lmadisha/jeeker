import { normaliseEmail } from '@jeeker/shared';
import type { EmailKind } from '../email/templates';
import { createBrevoEmail } from './email.brevo';
import { createResendEmail } from './email.resend';
import { configureSmtpEmail } from './email.smtp';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailAdapter {
  send(message: EmailMessage, kind?: EmailKind): Promise<void>;
}

const routeByKind: Record<EmailKind, 'auth' | 'payments' | 'updates'> = {
  email_code: 'auth',
  account_deleted: 'auth',
  account_suspended: 'auth',
  account_restored: 'auth',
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

function parseSender(value: string | undefined) {
  if (!value || /[\r\n\0]/.test(value)) return;
  const from = value.trim();
  const named = /^([^<>,;:@]+)<([^<>]+)>$/.exec(from);
  const email = normaliseEmail(named ? named[2] : from);
  if (!email) return;
  const name = named?.[1]?.trim();
  if (named && !name) return;
  return name ? { name, email } : { email };
}

/** Only the development entry supplies a fake factory. */
export function createEmailAdapter(
  env: NodeJS.ProcessEnv,
  createFake?: () => EmailAdapter,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): EmailAdapter | undefined {
  if (env.EMAIL_PROVIDER === 'fake') return createFake?.();
  if (env.EMAIL_PROVIDER === 'smtp') return configureSmtpEmail(env);
  if (env.EMAIL_PROVIDER !== 'routed') return;

  const resendKey = env.RESEND_API_KEY?.trim();
  const brevoKey = env.BREVO_API_KEY?.trim();
  const auth = parseSender(env.RESEND_FROM);
  const payments = parseSender(env.BREVO_PAYMENTS_FROM);
  const updates = parseSender(env.BREVO_UPDATES_FROM);
  if (!resendKey || !brevoKey || !auth || !payments || !updates) return;

  const routes = {
    auth: createResendEmail(resendKey, auth.name ? `${auth.name} <${auth.email}>` : auth.email, fetch),
    payments: createBrevoEmail(brevoKey, payments, fetch),
    updates: createBrevoEmail(brevoKey, updates, fetch),
  };
  return {
    send(message, kind) {
      return routes[kind === undefined ? 'updates' : routeByKind[kind]].send(message);
    },
  };
}

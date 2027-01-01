import { normaliseEmail } from '@jeeker/shared';
import type { EmailKind } from '../email/templates';
import { createResendEmail } from './email.resend';
import { configureSmtpEmail, createSmtpTransport } from './email.smtp';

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
  google_added: 'auth',
  google_removed: 'auth',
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

function readSender(rawName: string | undefined, rawEmail: string | undefined) {
  const address = normaliseEmail(rawEmail);
  const name = rawName?.trim();
  if (!address || !name || !rawName || rawName.includes('\0') || /[\r\n<>,;:@"]/.test(rawName)) return;
  return { name, address };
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
  const auth = readSender(env.RESEND_FROM_NAME, env.RESEND_FROM_EMAIL);
  const resendReplyTo = normaliseEmail(env.RESEND_REPLY_TO);
  const host = env.BREVO_SMTP_HOST?.trim();
  const portValue = env.BREVO_SMTP_PORT?.trim();
  const port = Number(portValue);
  const user = env.BREVO_SMTP_USER?.trim();
  const pass = env.BREVO_SMTP_PASS?.trim();
  const payments = readSender(env.BREVO_PAYMENT_NAME, env.BREVO_PAYMENT_EMAIL);
  const updates = readSender(env.BREVO_FROM_NAME, env.BREVO_FROM_EMAIL);
  const brevoReplyTo = normaliseEmail(env.BREVO_REPLY_TO);
  if (!resendKey || !auth || !resendReplyTo || !host || !user || !pass ||
      !portValue || !/^\d+$/.test(portValue) || port < 1 || port > 65535 ||
      !payments || !updates || !brevoReplyTo) return;

  const sendBrevo = createSmtpTransport(host, port, port === 465, { user, pass });
  const routes = {
    auth: createResendEmail(resendKey, `${auth.name} <${auth.address}>`, resendReplyTo, fetch),
    payments: { send: (message: EmailMessage) => sendBrevo({ ...message, from: payments, replyTo: brevoReplyTo }) },
    updates: { send: (message: EmailMessage) => sendBrevo({ ...message, from: updates, replyTo: brevoReplyTo }) },
  };
  return {
    send(message, kind) {
      return routes[kind === undefined ? 'updates' : routeByKind[kind]].send(message);
    },
  };
}

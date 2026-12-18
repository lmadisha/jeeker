import nodemailer from 'nodemailer';

import type { EmailAdapter, EmailMessage } from './email';

export function configureSmtpEmail(env: NodeJS.ProcessEnv): EmailAdapter | undefined {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM } = env;
  const port = Number(SMTP_PORT);
  if (!SMTP_HOST?.trim() || !Number.isInteger(port) || port < 1 || port > 65535 ||
      (SMTP_SECURE !== 'true' && SMTP_SECURE !== 'false') ||
      !SMTP_USER?.trim() || !SMTP_PASS || !EMAIL_FROM?.trim()) return;

  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: SMTP_SECURE === 'true',
    // Refuse plaintext AUTH to a remote relay; a local catcher such as Mailpit has no TLS.
    requireTLS: SMTP_SECURE !== 'true' && !['localhost', '127.0.0.1', '::1'].includes(SMTP_HOST.trim()),
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(message: EmailMessage) {
      await transport.sendMail({ ...message, from: EMAIL_FROM });
    },
  };
}

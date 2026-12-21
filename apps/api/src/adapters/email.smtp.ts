import nodemailer from 'nodemailer';

import type { EmailAdapter, EmailMessage } from './email';

export function createSmtpTransport(
  host: string,
  port: number,
  secure: boolean,
  auth: { user: string; pass: string },
) {
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    // Refuse plaintext AUTH to a remote relay; a local catcher such as Mailpit has no TLS.
    requireTLS: !secure && !['localhost', '127.0.0.1', '::1'].includes(host.trim()),
    auth,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return async (message: EmailMessage & { from: string | { name: string; address: string }; replyTo?: string }) => {
    try {
      await transport.sendMail(message);
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      throw new Error(typeof code === 'string' && /^[A-Z_]{1,32}$/.test(code)
        ? code
        : 'Email provider request failed');
    }
  };
}

export function configureSmtpEmail(env: NodeJS.ProcessEnv): EmailAdapter | undefined {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM } = env;
  const port = Number(SMTP_PORT);
  if (!SMTP_HOST?.trim() || !Number.isInteger(port) || port < 1 || port > 65535 ||
      (SMTP_SECURE !== 'true' && SMTP_SECURE !== 'false') ||
      !SMTP_USER?.trim() || !SMTP_PASS || !EMAIL_FROM?.trim()) return;

  const send = createSmtpTransport(SMTP_HOST, port, SMTP_SECURE === 'true', { user: SMTP_USER, pass: SMTP_PASS });
  return {
    send(message) {
      return send({ ...message, from: EMAIL_FROM });
    },
  };
}

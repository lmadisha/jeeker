import type { EmailAdapter } from './email';
import { postEmail } from './email.http';

export function createBrevoEmail(
  apiKey: string,
  sender: { name?: string; email: string },
  fetch: typeof globalThis.fetch = globalThis.fetch,
): EmailAdapter {
  return {
    send({ to, subject, html, text }) {
      return postEmail(
        fetch, 'https://api.brevo.com/v3/smtp/email', { 'api-key': apiKey },
        { sender, to: [{ email: to }], subject, htmlContent: html, textContent: text },
        'code',
      );
    },
  };
}

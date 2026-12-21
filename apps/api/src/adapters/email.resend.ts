import type { EmailAdapter } from './email';
import { postEmail } from './email.http';

export function createResendEmail(
  apiKey: string,
  from: string,
  replyTo: string,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): EmailAdapter {
  return {
    send({ to, subject, html, text }) {
      return postEmail(
        fetch, 'https://api.resend.com/emails', { Authorization: `Bearer ${apiKey}` },
        { from, to: [to], subject, html, text, reply_to: replyTo },
      );
    },
  };
}

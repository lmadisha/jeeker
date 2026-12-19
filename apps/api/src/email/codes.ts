import { createHmac, timingSafeEqual } from 'node:crypto';

import type { EmailAdapter } from '../adapters/email';
import { renderEmail } from './templates';

export const EMAIL_CODE_WINDOW_MS = 10 * 60 * 1000;
const CODE_PATTERN = /^[0-9]{6}$/;

interface CodeOptions {
  fixedCode?: string;
  publicUrl?: string;
}

export class EmailDeliveryError extends Error {
  constructor() {
    super('Email delivery is unavailable.');
  }
}

export class EmailCodes {
  constructor(
    private readonly adapter: EmailAdapter,
    private readonly secret: string,
    private readonly options: CodeOptions = {},
  ) {
    if (Buffer.byteLength(secret) < 32) throw new Error('EMAIL_CODE_SECRET must contain at least 32 bytes.');
    if (options.fixedCode !== undefined && !CODE_PATTERN.test(options.fixedCode)) {
      throw new Error('The fixed development email code must contain six digits.');
    }
  }

  private code(subject: string, email: string, sentAt: number) {
    if (this.options.fixedCode !== undefined) return this.options.fixedCode;
    const digest = createHmac('sha256', this.secret).update(`${subject}:${email}:${sentAt}`).digest('hex');
    return String(BigInt(`0x${digest}`) % 1_000_000n).padStart(6, '0');
  }

  async send(subject: string, email: string, sentAt: number) {
    const code = this.code(subject, email, sentAt);
    const message = renderEmail('email_code', { code, publicUrl: this.options.publicUrl });
    try {
      await this.adapter.send({ to: email, ...message }, 'email_code');
    } catch {
      // SMTP errors can include the recipient, SMTP response and credentials.
      throw new EmailDeliveryError();
    }
  }

  async check(subject: string, email: string, code: string, sentAt: number) {
    if (!CODE_PATTERN.test(code)) return false;
    return timingSafeEqual(Buffer.from(code), Buffer.from(this.code(subject, email, sentAt)));
  }
}

export function createEmailCodes(adapter: EmailAdapter | undefined, secret: string | undefined, options?: CodeOptions) {
  if (!adapter || !secret || Buffer.byteLength(secret) < 32) return;
  return new EmailCodes(adapter, secret, options);
}

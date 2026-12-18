import { createHmac, timingSafeEqual } from 'node:crypto';

import type { EmailAdapter } from '../adapters/email';
import { renderEmail } from './templates';

const WINDOW_MS = 10 * 60 * 1000;
const CODE_PATTERN = /^[0-9]{6}$/;

interface CodeOptions {
  now?: () => number;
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

  /** The code's window. A resend in the same window repeats the code, so wrong tries are counted per window. */
  window() {
    return Math.floor((this.options.now?.() ?? Date.now()) / WINDOW_MS);
  }

  private code(userId: string, email: string, window: number) {
    if (this.options.fixedCode !== undefined) return this.options.fixedCode;
    const digest = createHmac('sha256', this.secret).update(`${userId}:${email}:${window}`).digest('hex');
    return String(BigInt(`0x${digest}`) % 1_000_000n).padStart(6, '0');
  }

  async send(userId: string, email: string) {
    const code = this.code(userId, email, this.window());
    const message = renderEmail('email_code', { code, publicUrl: this.options.publicUrl });
    try {
      await this.adapter.send({ to: email, ...message }, 'email_code');
    } catch {
      // SMTP errors can include the recipient, SMTP response and credentials.
      throw new EmailDeliveryError();
    }
  }

  async check(userId: string, email: string, code: string) {
    if (!CODE_PATTERN.test(code)) return false;
    const window = this.window();
    const candidate = Buffer.from(code);
    const current = timingSafeEqual(candidate, Buffer.from(this.code(userId, email, window)));
    const previous = timingSafeEqual(candidate, Buffer.from(this.code(userId, email, window - 1)));
    return current || previous;
  }
}

export function createEmailCodes(adapter: EmailAdapter | undefined, secret: string | undefined, options?: CodeOptions) {
  if (!adapter || !secret || Buffer.byteLength(secret) < 32) return;
  return new EmailCodes(adapter, secret, options);
}

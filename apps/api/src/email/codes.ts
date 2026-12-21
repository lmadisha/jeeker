import { CODE_WINDOW_MS, VerificationCode } from '../accounts/verification-code';
import type { EmailAdapter } from '../adapters/email';
import { renderEmail } from './templates';

export const EMAIL_CODE_WINDOW_MS = CODE_WINDOW_MS;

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
  private readonly codes: VerificationCode;

  constructor(
    private readonly adapter: EmailAdapter,
    secret: string,
    private readonly options: CodeOptions = {},
  ) {
    this.codes = new VerificationCode(secret, options.fixedCode);
  }

  async send(subject: string, email: string, sentAt: number) {
    const code = this.codes.code(subject, email, sentAt);
    const message = renderEmail('email_code', { code, publicUrl: this.options.publicUrl });
    try {
      await this.adapter.send({ to: email, ...message }, 'email_code');
    } catch {
      // SMTP errors can include the recipient, SMTP response and credentials.
      throw new EmailDeliveryError();
    }
  }

  async check(subject: string, email: string, code: string, sentAt: number) {
    return this.codes.check(subject, email, code, sentAt);
  }
}

export function createEmailCodes(adapter: EmailAdapter | undefined, secret: string | undefined, options?: CodeOptions) {
  if (!adapter || !secret || Buffer.byteLength(secret) < 32) return;
  return new EmailCodes(adapter, secret, options);
}

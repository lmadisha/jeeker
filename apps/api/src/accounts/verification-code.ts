import { createHmac, timingSafeEqual } from 'node:crypto';

export const CODE_WINDOW_MS = 10 * 60 * 1000;
const CODE_PATTERN = /^[0-9]{6}$/;

export class VerificationCode {
  constructor(private readonly secret: string, private readonly fixedCode?: string) {
    if (Buffer.byteLength(secret) < 32) throw new Error('EMAIL_CODE_SECRET must contain at least 32 bytes.');
    if (fixedCode !== undefined && !CODE_PATTERN.test(fixedCode)) {
      throw new Error('The fixed development code must contain six digits.');
    }
  }

  code(subject: string, target: string, sentAt: number, domain?: 'phone') {
    if (this.fixedCode !== undefined) return this.fixedCode;
    const input = domain ? JSON.stringify([domain, subject, target, sentAt]) : `${subject}:${target}:${sentAt}`;
    const digest = createHmac('sha256', this.secret).update(input).digest('hex');
    return String(BigInt(`0x${digest}`) % 1_000_000n).padStart(6, '0');
  }

  check(subject: string, target: string, code: string, sentAt: number, domain?: 'phone') {
    return CODE_PATTERN.test(code)
      && timingSafeEqual(Buffer.from(code), Buffer.from(this.code(subject, target, sentAt, domain)));
  }
}

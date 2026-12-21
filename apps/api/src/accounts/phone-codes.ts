import type { PhoneChannel } from '@jeeker/shared';

import en from '../../../../packages/i18n/src/en.json';
import type { PhoneAdapters } from '../adapters/phone';
import { VerificationCode } from './verification-code';

export class PhoneCodes {
  private readonly codes: VerificationCode;

  constructor(private readonly adapters: PhoneAdapters, secret: string, fixedCode?: string) {
    this.codes = new VerificationCode(secret, fixedCode);
  }

  async send(subject: string, phone: string, sentAt: number, channel: PhoneChannel) {
    const adapter = this.adapters[channel];
    if (!adapter) return 'sign_in_unavailable' as const;
    const code = this.codes.code(subject, phone, sentAt, 'phone');
    try {
      await adapter.send(phone, en.signIn.phoneCodeMessage.replace('{code}', code));
      return null;
    } catch {
      return 'sign_in_unavailable' as const;
    }
  }

  available(channel: PhoneChannel) {
    return this.adapters[channel] !== undefined;
  }

  check(subject: string, phone: string, code: string, sentAt: number) {
    return this.codes.check(subject, phone, code, sentAt, 'phone');
  }
}

export function createPhoneCodes(adapters: PhoneAdapters, secret: string | undefined, fixedCode?: string) {
  if ((!adapters.sms && !adapters.whatsapp) || !secret || Buffer.byteLength(secret) < 32) return;
  return new PhoneCodes(adapters, secret, fixedCode);
}

import type { PhoneAdapters, PhoneMessageAdapter } from './phone';

export class FakePhoneMessageAdapter implements PhoneMessageAdapter {
  async send() {
    // Development and tests use a fixed code without sending a message.
  }
}

export function fakePhoneAdapters(): PhoneAdapters {
  return { sms: new FakePhoneMessageAdapter(), whatsapp: new FakePhoneMessageAdapter() };
}

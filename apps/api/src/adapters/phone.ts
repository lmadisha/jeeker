import type { PhoneChannel } from '@jeeker/shared';

import { postJson } from './email.http';

export interface PhoneMessageAdapter {
  send(phone: string, text: string): Promise<void>;
}

export type PhoneAdapters = Partial<Record<PhoneChannel, PhoneMessageAdapter>>;

export function createPhoneAdapters(env: NodeJS.ProcessEnv, fetch = globalThis.fetch): PhoneAdapters {
  const { TEXTBEE_API_KEY, TEXTBEE_DEVICE_ID, WAHA_URL, WAHA_API_KEY, WAHA_SESSION } = env;
  const adapters: PhoneAdapters = {};
  if (TEXTBEE_API_KEY && TEXTBEE_DEVICE_ID) {
    adapters.sms = {
      send: (phone, message) => postJson(fetch, 'https://api.textbee.dev/api/v1/gateway/send-sms',
        { 'x-api-key': TEXTBEE_API_KEY }, { recipients: [phone], message, deviceId: TEXTBEE_DEVICE_ID }),
    };
  }
  const wahaUrl = wahaEndpoint(WAHA_URL);
  if (wahaUrl && WAHA_API_KEY && WAHA_SESSION) {
    adapters.whatsapp = {
      send: (phone, text) => postJson(fetch, wahaUrl, { 'X-Api-Key': WAHA_API_KEY },
        { chatId: `${phone.slice(1)}@c.us`, text, session: WAHA_SESSION }),
    };
  }
  return adapters;
}

function wahaEndpoint(value: string | undefined) {
  if (!value) return;
  try {
    const url = new URL(value);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return;
    if (url.username || url.password || url.search || url.hash) return;
    return `${url.href.replace(/\/+$/, '')}/api/sendText`;
  } catch {
    return;
  }
}

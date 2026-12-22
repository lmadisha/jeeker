import type { PhoneChannel } from '@jeeker/shared';

import { postJson } from './email.http';

export interface PhoneMessageAdapter {
  send(phone: string, text: string): Promise<void>;
}

export type PhoneAdapters = Partial<Record<PhoneChannel, PhoneMessageAdapter>>;

export function createPhoneAdapters(env: NodeJS.ProcessEnv, fetch = globalThis.fetch): PhoneAdapters {
  const { WAHA_URL, WAHA_API_KEY, WAHA_SESSION } = env;
  const adapters: PhoneAdapters = {};
  const textBee = textBeeSms(env, fetch);
  const twilio = twilioSms(env, fetch);
  if (textBee && twilio) adapters.sms = withFallback(textBee, twilio);
  else if (textBee) adapters.sms = { send: async (phone, text) => { await textBee.post(phone, text); } };
  else if (twilio) adapters.sms = twilio;
  const wahaUrl = wahaEndpoint(WAHA_URL);
  if (wahaUrl && WAHA_API_KEY && WAHA_SESSION) {
    adapters.whatsapp = {
      send: async (phone, text) => {
        await postJson(fetch, wahaUrl, { 'X-Api-Key': WAHA_API_KEY },
          { chatId: `${phone.slice(1)}@c.us`, text, session: WAHA_SESSION });
      },
    };
  }
  return adapters;
}

type TextBee = NonNullable<ReturnType<typeof textBeeSms>>;

function textBeeSms({ TEXTBEE_API_KEY, TEXTBEE_DEVICE_ID }: NodeJS.ProcessEnv, fetch: typeof globalThis.fetch) {
  if (!TEXTBEE_API_KEY || !TEXTBEE_DEVICE_ID) return;
  const gateway = 'https://api.textbee.dev/api/v1/gateway';
  const headers = { 'x-api-key': TEXTBEE_API_KEY };
  return {
    post: (phone: string, message: string) => postJson(fetch, `${gateway}/send-sms`, headers,
      { recipients: [phone], message, deviceId: TEXTBEE_DEVICE_ID }),
    /** Lower-cased status of the batch, or undefined when it cannot be read within `timeout`. */
    async status(batchId: string, timeout: number) {
      // Not AbortSignal.timeout: test fake timers cannot drive it.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetch(
          `${gateway}/devices/${encodeURIComponent(TEXTBEE_DEVICE_ID)}/sms-batch/${encodeURIComponent(batchId)}`,
          { headers, redirect: 'manual', signal: controller.signal },
        );
        if (!response.ok) {
          await response.body?.cancel();
          return;
        }
        const body = await response.json() as { data?: { messages?: { status?: unknown }[] } } | null;
        const status = body?.data?.messages?.[0]?.status;
        return typeof status === 'string' ? status.toLowerCase() : undefined;
      } catch {
        return;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

function twilioSms(env: NodeJS.ProcessEnv, fetch: typeof globalThis.fetch): PhoneMessageAdapter | undefined {
  const sid = env.TWILIO_ACCOUNT_SID?.trim();
  const token = env.TWILIO_AUTH_TOKEN?.trim();
  const service = env.TWILIO_MESSAGING_SERVICE_SID?.trim();
  // The account SID goes in the URL path, so its shape is checked.
  if (!sid || !/^AC[0-9a-f]{32}$/i.test(sid) || !token || !service || !/^MG[0-9a-f]{32}$/i.test(service)) return;
  const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;
  const headers = { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` };
  return {
    send: async (phone, text) => {
      await postJson(fetch, url, headers,
        new URLSearchParams({ To: phone, MessagingServiceSid: service, Body: text }));
    },
  };
}

// Worst case is 10 s TextBee + 6 s confirmation + 10 s Twilio, under maxDuration 30 in vercel.json.
const CONFIRM_MS = 6_000;
const POLL_MS = 1_500;

// Both providers send the same text (same code), so a late duplicate SMS is harmless.
function withFallback(textBee: TextBee, twilio: PhoneMessageAdapter): PhoneMessageAdapter {
  return {
    async send(phone, text) {
      let response: Response;
      try {
        response = await textBee.post(phone, text);
      } catch {
        return twilio.send(phone, text);
      }
      const body = await response.json().catch(() => null) as { data?: { smsBatchId?: unknown } } | null;
      const batchId = body?.data?.smsBatchId;
      let status: string | undefined;
      if (typeof batchId === 'string' && batchId) {
        const deadline = Date.now() + CONFIRM_MS;
        while (status !== 'sent' && status !== 'delivered' && status !== 'failed' && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, deadline - Date.now())));
          const remaining = deadline - Date.now();
          if (remaining > 0) status = await textBee.status(batchId, remaining);
        }
      }
      if (status === 'sent' || status === 'delivered') return;
      try {
        await twilio.send(phone, text);
      } catch (error) {
        // TextBee accepted an unconfirmed message and may still deliver it.
        if (status === 'failed') throw error;
      }
    },
  };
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

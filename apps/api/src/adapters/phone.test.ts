import { afterEach, expect, test, vi } from 'vitest';

import { createPhoneAdapters } from './phone';

const phone = '+27821234567';
const message = 'Fixture message';
const env = {
  TEXTBEE_API_KEY: 'fixture-sms-key',
  TEXTBEE_DEVICE_ID: 'fixture-device',
  WAHA_API_KEY: 'fixture-wa-key',
  WAHA_SESSION: 'default',
  WAHA_URL: 'https://waha.example.net/',
};

test.each([
  ['sms', 'https://api.textbee.dev/api/v1/gateway/send-sms', 'x-api-key', env.TEXTBEE_API_KEY,
    { recipients: [phone], message, deviceId: env.TEXTBEE_DEVICE_ID }],
  ['whatsapp', 'https://waha.example.net/api/sendText', 'X-Api-Key', env.WAHA_API_KEY,
    { chatId: '27821234567@c.us', text: message, session: env.WAHA_SESSION }],
] as const)('%s posts to the provider and discards response error data', async (channel, url, header, key, body) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(Response.json({ code: key, message: phone }, { status: 403 }));
  const adapter = createPhoneAdapters(env, fetch)[channel]!;
  await adapter.send(phone, message);
  expect(fetch).toHaveBeenCalledWith(url, {
    method: 'POST', headers: { [header]: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'manual', signal: expect.any(AbortSignal),
  });
  await expect(adapter.send(phone, message)).rejects.toThrow(/^403$/);
});

test.each([
  ['http://localhost:3000', true], ['http://127.0.0.1:3000', true],
  ['http://waha.example.net', false], ['ftp://localhost', false], ['invalid', false],
])('WAHA URL %s configuration is %s', (WAHA_URL, configured) => {
  expect(Boolean(createPhoneAdapters({ ...env, WAHA_URL }).whatsapp)).toBe(configured);
});

const twilioEnv = {
  TWILIO_ACCOUNT_SID: `AC${'0'.repeat(32)}`,
  TWILIO_AUTH_TOKEN: 'fixture-twilio-token',
  TWILIO_MESSAGING_SERVICE_SID: `MG${'1'.repeat(32)}`,
};
const textBee = { TEXTBEE_API_KEY: env.TEXTBEE_API_KEY, TEXTBEE_DEVICE_ID: env.TEXTBEE_DEVICE_ID };
const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioEnv.TWILIO_ACCOUNT_SID}/Messages.json`;
const statusUrl = `https://api.textbee.dev/api/v1/gateway/devices/${env.TEXTBEE_DEVICE_ID}/sms-batch/batch%2F1`;

const accepted = () => Response.json({ data: { smsBatchId: 'batch/1' } });
const status = (value: string) => () => Response.json({ data: { messages: [{ status: value }] } });
const reply = (code: number) => () => new Response(phone, { status: code });
const networkError = () => Promise.reject(new Error(`${env.TEXTBEE_API_KEY} ${phone}`));
const hang = (init?: RequestInit) => new Promise<Response>((_, reject) => {
  init!.signal!.addEventListener('abort', () => reject(new Error('aborted')));
});

type Step = (init?: RequestInit) => Response | Promise<Response>;

/** Sends once with both providers. The last status step repeats. */
async function fallback(send: Step, poll: Step, twilio: Step) {
  vi.useFakeTimers();
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    if (url === twilioUrl) return twilio(init);
    return String(url).endsWith('/send-sms') ? send(init) : poll(init);
  });
  const sent = createPhoneAdapters({ ...textBee, ...twilioEnv }, fetch).sms!.send(phone, message);
  const result = sent.then(() => 'sent', (error: Error) => error.message);
  const start = Date.now();
  let elapsed = 0;
  void result.then(() => { elapsed = Date.now() - start; });
  await vi.advanceTimersByTimeAsync(10_000);
  const calls = (url: string) => fetch.mock.calls.filter(([called]) => called === url);
  return { result: await result, elapsed, fetch, polls: calls(statusUrl).length, twilio: calls(twilioUrl).length };
}

afterEach(() => { vi.useRealTimers(); });

test.each<[string, Step, Step, Step, string, number, number]>([
  ['sent', accepted, status('SENT'), reply(201), 'sent', 1, 0],
  ['delivered', accepted, status('delivered'), reply(201), 'sent', 1, 0],
  ['TextBee HTTP error', reply(500), status('sent'), reply(201), 'sent', 0, 1],
  ['TextBee network error', networkError, status('sent'), reply(201), 'sent', 0, 1],
  ['both refused', reply(500), status('sent'), reply(401), '401', 0, 1],
  ['failed, Twilio accepts', accepted, status('failed'), reply(201), 'sent', 1, 1],
  ['failed, Twilio refuses', accepted, status('FAILED'), reply(400), '400', 1, 1],
  ['still dispatched, Twilio accepts', accepted, status('dispatched'), reply(201), 'sent', 3, 1],
  ['still dispatched, Twilio refuses', accepted, status('dispatched'), reply(400), 'sent', 3, 1],
  ['status request errors', accepted, reply(503), reply(201), 'sent', 3, 1],
  ['status body invalid', accepted, () => new Response('nope'), reply(201), 'sent', 3, 1],
  ['missing batch id', () => Response.json({ data: {} }), status('sent'), reply(201), 'sent', 0, 1],
  ['numeric batch id', () => Response.json({ data: { smsBatchId: 1 } }), status('sent'), reply(400), 'sent', 0, 1],
  ['unreadable send response', () => new Response('nope'), status('sent'), reply(201), 'sent', 0, 1],
])('SMS fallback: %s', async (_, send, poll, twilio, result, polls, twilioCalls) => {
  await expect(fallback(send, poll, twilio)).resolves.toMatchObject({ result, polls, twilio: twilioCalls });
});

test('a hanging status request is cut off at 6 seconds', async () => {
  const run = await fallback(accepted, hang, reply(201));
  expect(run).toMatchObject({ result: 'sent', elapsed: 6000, polls: 1, twilio: 1 });
  expect(run.fetch).toHaveBeenCalledWith(statusUrl, {
    headers: { 'x-api-key': env.TEXTBEE_API_KEY }, redirect: 'manual', signal: expect.any(AbortSignal),
  });
});

test('TextBee alone sends once without polling', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(accepted());
  await createPhoneAdapters(textBee, fetch).sms!.send(phone, message);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('Twilio alone posts a form and exposes only the status', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ message: `${twilioEnv.TWILIO_AUTH_TOKEN} ${phone}` }, { status: 401 }));
  const padded = Object.fromEntries(Object.entries(twilioEnv).map(([name, value]) => [name, ` ${value}\n`]));
  const adapter = createPhoneAdapters(padded, fetch).sms!;
  await adapter.send(phone, message);
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe(twilioUrl);
  expect(init).toEqual({
    method: 'POST', redirect: 'manual', signal: expect.any(AbortSignal), body: expect.any(URLSearchParams),
    headers: {
      Authorization: `Basic ${btoa(`${twilioEnv.TWILIO_ACCOUNT_SID}:${twilioEnv.TWILIO_AUTH_TOKEN}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
  expect(Object.fromEntries(init!.body as URLSearchParams)).toEqual(
    { To: phone, MessagingServiceSid: twilioEnv.TWILIO_MESSAGING_SERVICE_SID, Body: message });
  await expect(adapter.send(phone, message)).rejects.toThrow(/^401$/);
});

test.each<[string, string | undefined]>([
  ['TWILIO_ACCOUNT_SID', undefined], ['TWILIO_ACCOUNT_SID', 'AC123'],
  ['TWILIO_ACCOUNT_SID', `AC${'0'.repeat(32)}/../x`], ['TWILIO_AUTH_TOKEN', '  '],
  ['TWILIO_MESSAGING_SERVICE_SID', undefined], ['TWILIO_MESSAGING_SERVICE_SID', `AC${'1'.repeat(32)}`],
])('Twilio is ignored when %s is %s', async (name, value) => {
  const config = { ...twilioEnv, [name]: value };
  expect(createPhoneAdapters(config).sms).toBeUndefined();
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply(500)());
  await expect(createPhoneAdapters({ ...textBee, ...config }, fetch).sms!.send(phone, message)).rejects.toThrow(/^500$/);
  expect(fetch).toHaveBeenCalledTimes(1);
});

import { expect, test, vi } from 'vitest';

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

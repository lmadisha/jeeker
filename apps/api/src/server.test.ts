import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { expect, test } from 'vitest';

import { createApiServer } from './server';

test('GET /health returns a JSON liveness response', async () => {
  const server = createApiServer().listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected the API to listen on a TCP port');
    }

    const response = await fetch(`http://127.0.0.1:${address.port}/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({ status: 'ok' });
  } finally {
    server.close();
    await once(server, 'close');
  }
});

const webhookPath = '/v1/webhooks/payments';
const signedBody = `{
  "id": "event-1",
  "type": "CHARGE_SUCCEEDED",
  "reference": "booking-1",
  "amount": { "cents": 11500, "currency": "ZAR" }
}`;

const webhookTest = test.extend<{
  paymentProvider: FakePaymentProvider;
  start: (options?: Parameters<typeof createApiServer>[0]) => Promise<string>;
}>({
  paymentProvider: async ({}, use) => {
    await use(new FakePaymentProvider(randomUUID()));
  },
  start: async ({}, use) => {
    let server: ReturnType<typeof createApiServer> | undefined;

    try {
      await use(async (options) => {
        server = createApiServer(options).listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') {
          throw new Error('Expected the API to listen on a TCP port');
        }
        return `http://127.0.0.1:${address.port}${webhookPath}`;
      });
    } finally {
      if (server?.listening) {
        server.close();
        await once(server, 'close');
      }
    }
  },
});

webhookTest('accepts the original signed bytes, including a provider retry', async ({ paymentProvider, start }) => {
  const url = await start({ paymentProvider });
  const headers = paymentProvider.signMessage(Buffer.from(signedBody));

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, { method: 'POST', headers, body: signedBody });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  }
});

for (const { name, body, signed } of [
  { name: 'a tampered', body: `${signedBody} `, signed: signedBody },
  { name: 'an unsigned', body: signedBody, signed: undefined },
  { name: 'a signed malformed', body: '{', signed: '{' },
]) {
  webhookTest(`rejects ${name} message with the API error shape`, async ({ paymentProvider, start }) => {
    const url = await start({ paymentProvider });
    const headers = signed === undefined ? {} : paymentProvider.signMessage(Buffer.from(signed));
    const response = await fetch(url, { method: 'POST', headers, body });

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({
      error: { code: 'invalid_payment_webhook', message: expect.any(String) },
    });
  });
}

webhookTest('rejects GET and advertises POST', async ({ paymentProvider, start }) => {
  const url = await start({ paymentProvider });
  const response = await fetch(url);

  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('POST');
  expect(await response.json()).toMatchObject({ error: { code: 'method_not_allowed' } });
});

webhookTest('rejects an oversized streamed body without a Content-Length header', async ({ paymentProvider, start }) => {
  const url = await start({ paymentProvider });
  const body = new Blob(['é'.repeat(512 * 1024), ' ']).stream();
  const request: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half' };
  const response = await fetch(url, request);

  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ error: { code: 'payload_too_large' } });
});

webhookTest('returns 503 when no provider is configured', async ({ start }) => {
  const url = await start();
  const response = await fetch(url, { method: 'POST', body: signedBody });

  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ error: { code: 'payment_provider_unavailable' } });
});

webhookTest('routes only POST to the job applications handler', async ({ start }) => {
  const url = (await start()).replace(webhookPath, '/v1/jobs/11111111-1111-4111-8111-111111111111/applications');
  const post = await fetch(url, { method: 'POST' });
  expect(post.status).toBe(401);
  expect(await post.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  const get = await fetch(url);
  expect(get.status).toBe(405);
  expect(get.headers.get('allow')).toBe('POST');
});

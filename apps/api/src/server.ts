import { Buffer } from 'node:buffer';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import type { PaymentProvider } from '@jeeker/payments';

const MAX_WEBHOOK_BYTES = 1024 * 1024;

function sendError(response: ServerResponse, status: number, code: string, message: string) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ error: { code, message } }));
}

async function handlePaymentWebhook(
  request: IncomingMessage,
  response: ServerResponse,
  paymentProvider: PaymentProvider | undefined,
) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    sendError(response, 405, 'method_not_allowed', 'Use POST for payment webhooks.');
    return;
  }

  if (!paymentProvider) {
    sendError(response, 503, 'payment_provider_unavailable', 'Payment webhook verification is unavailable.');
    return;
  }

  const chunks: Buffer[] = [];
  let size = 0;
  // Keep the socket open long enough to send 413 when we stop reading early.
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_WEBHOOK_BYTES) {
      response.setHeader('Connection', 'close');
      sendError(response, 413, 'payload_too_large', 'Payment webhook bodies must be at most 1 MiB.');
      return;
    }
    chunks.push(chunk);
  }

  const result = await paymentProvider.verifyMessage(Buffer.concat(chunks, size), request.headers);
  if (!result.ok) {
    sendError(response, 400, 'invalid_payment_webhook', 'The payment webhook could not be verified.');
    return;
  }

  response.writeHead(200).end();
}

export function createApiHandler({ paymentProvider }: { paymentProvider?: PaymentProvider } = {}) {
  return (request: IncomingMessage, response: ServerResponse) => {
    const path = request.url?.split('?', 1)[0];
    if (request.method === 'GET' && path === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (path === '/v1/webhooks/payments') {
      void handlePaymentWebhook(request, response, paymentProvider).catch(() => {
        if (!response.destroyed) {
          sendError(response, 500, 'internal_error', 'Payment webhook verification failed.');
        }
      });
      return;
    }

    response.writeHead(404).end();
  };
}

export function createApiServer(options: { paymentProvider?: PaymentProvider } = {}) {
  return createServer(createApiHandler(options));
}

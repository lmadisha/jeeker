import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

import type { ProviderEvent } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { expect, test, vi } from 'vitest';

import type { SystemDb, Tx } from './db';
import { InMemoryLedgerRepository } from './ledger/ledger.repository.fake';

import { createApiServer } from './server';

vi.mock('./ledger/ledger.repository.postgres', async () => ({
  PostgresLedgerRepository: (await import('./ledger/ledger.repository.fake'))
    .InMemoryLedgerRepository,
}));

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

const unusedSystemDb: SystemDb = {
  async transaction() {
    throw new Error('This request must finish before opening a transaction');
  },
};

// Answers the webhook's queries with no prior disposition and accepts the unmatched-charge insert.
const emptyTx = (): Tx => ({ query: (async () => ({ rows: [], rowCount: 0 })) as unknown as Tx['query'] });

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

webhookTest(
  'acknowledges the original signed bytes for an unknown booking, including a provider retry',
  async ({ paymentProvider, start }) => {
    const tx = emptyTx();
    const url = await start({ paymentProvider, systemDb: { transaction: (run) => run(tx) } });
    const reference = 'https://example.test/unexpected-reference';
    const body = signedBody.replace('booking-1', reference);
    const headers = paymentProvider.signMessage(Buffer.from(body));
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(url, { method: 'POST', headers, body });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('');
      }
      expect(alarm).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(alarm.mock.calls)).not.toContain(reference);
    } finally {
      alarm.mockRestore();
    }
  },
);

webhookTest(
  'funds a signed charge once and records one hold',
  async ({ paymentProvider, start }) => {
    const booking = {
      id: randomUUID(),
      status: 'awaiting_payment',
      price_cents: '10000',
      fee_cents: '1500',
      currency: 'ZAR',
      application_id: randomUUID(),
      job_id: randomUUID(),
    };
    const query = vi.fn(async (statement: string) => {
      if (/from public\.jobs j/i.test(statement))
        return { rows: [{ job: 'open', application: 'pending' }] };
      if (/from public\.ledger_entries/i.test(statement)) return { rows: [{}], rowCount: 1 };
      if (statement.trim().startsWith('select')) return { rows: [{ ...booking }] };
      if (/update public\.bookings/i.test(statement)) booking.status = 'funded';
      return { rowCount: 1 };
    });
    const tx = { query: query as unknown as Tx['query'] };
    const append = vi.spyOn(InMemoryLedgerRepository.prototype, 'append');
    const systemDb: SystemDb = { transaction: (run) => run(tx) };
    const url = await start({ paymentProvider, systemDb });
    const body = signedBody.replace('booking-1', booking.id);
    const headers = paymentProvider.signMessage(Buffer.from(body));

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(url, { method: 'POST', headers, body });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('');
      }

      // The replay is recognised from the existing hold before the ledger is touched.
      expect(append).toHaveBeenCalledTimes(1);
      expect(append).toHaveBeenCalledWith(
        {
          bookingId: booking.id,
          type: 'hold',
          amountCents: 11500,
          currency: 'ZAR',
          providerEventId: 'event-1',
        },
        tx,
      );
      expect(await append.mock.results[0]?.value).toBe('written');

      const updates = query.mock.calls
        .map(([sql]) => sql)
        .filter((sql) => /update public\./i.test(sql));
      expect(updates).toEqual([
        expect.stringMatching(/update public\.bookings.*funded/is),
        expect.stringMatching(/update public\.applications.*hired/is),
        expect.stringMatching(/update public\.jobs.*filled/is),
      ]);
    } finally {
      append.mockRestore();
    }
  },
);

for (const [name, bookingStatus, overrides] of [
  ['cancelled booking', 'cancelled', {}],
  ['incorrect amount', 'awaiting_payment', { amount: { cents: 11499, currency: 'ZAR' } }],
  ['incorrect currency', 'awaiting_payment', { amount: { cents: 11500, currency: 'USD' } }],
  ['unknown booking', null, {}],
  ['failed charge', 'awaiting_payment', { type: 'CHARGE_FAILED' }],
] satisfies [string, string | null, Partial<ProviderEvent>][]) {
  webhookTest(`acknowledges a ${name} without writing`, async ({ paymentProvider, start }) => {
    const bookingId = randomUUID();
    const query = vi.fn(async (statement: string) => ({
      rowCount: 0,
      rows: !/from public\.bookings/i.test(statement) ? [] : bookingStatus
        ? [
            {
              id: bookingId,
              status: bookingStatus,
              price_cents: '10000',
              fee_cents: '1500',
              currency: 'ZAR',
            },
          ]
        : [],
    }));
    const tx = { query: query as unknown as Tx['query'] };
    const systemDb: SystemDb = { transaction: (run) => run(tx) };
    const url = await start({ paymentProvider, systemDb });
    const body = JSON.stringify({
      id: 'event-1',
      type: 'CHARGE_SUCCEEDED',
      reference: bookingId,
      amount: { cents: 11500, currency: 'ZAR' },
      ...overrides,
    } satisfies ProviderEvent);
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    const append = vi.spyOn(InMemoryLedgerRepository.prototype, 'append');

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: paymentProvider.signMessage(Buffer.from(body)),
        body,
      });
      const failed = overrides.type === 'CHARGE_FAILED';
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('');
      if (failed) expect(query).not.toHaveBeenCalled();
      else {
        expect(query).toHaveBeenCalledWith(expect.stringMatching(/for update/i), [bookingId]);
        const inserts = query.mock.calls.filter(([sql]) => /insert into public\.unmatched_charges/i.test(sql));
        expect(inserts).toHaveLength(1);
      }
      expect(append).not.toHaveBeenCalled();
      expect(alarm).toHaveBeenCalledTimes(failed ? 0 : 1);
    } finally {
      append.mockRestore();
      alarm.mockRestore();
    }
  });
}

for (const { name, body, signed } of [
  { name: 'a tampered', body: `${signedBody} `, signed: signedBody },
  { name: 'an unsigned', body: signedBody, signed: undefined },
  { name: 'a signed malformed', body: '{', signed: '{' },
]) {
  webhookTest(
    `rejects ${name} message with the API error shape`,
    async ({ paymentProvider, start }) => {
      const url = await start({ paymentProvider, systemDb: unusedSystemDb });
      const headers = signed === undefined ? {} : paymentProvider.signMessage(Buffer.from(signed));
      const response = await fetch(url, { method: 'POST', headers, body });

      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(await response.json()).toEqual({
        error: { code: 'invalid_payment_webhook', message: expect.any(String) },
      });
    },
  );
}

webhookTest('rejects GET and advertises POST', async ({ paymentProvider, start }) => {
  const url = await start({ paymentProvider, systemDb: unusedSystemDb });
  const response = await fetch(url);

  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('POST');
  expect(await response.json()).toMatchObject({ error: { code: 'method_not_allowed' } });
});

webhookTest(
  'rejects an oversized streamed body without a Content-Length header',
  async ({ paymentProvider, start }) => {
    const url = await start({ paymentProvider, systemDb: unusedSystemDb });
    const body = new Blob(['é'.repeat(512 * 1024), ' ']).stream();
    const request: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half' };
    const response = await fetch(url, request);

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: 'payload_too_large' } });
  },
);

webhookTest('returns 503 when no provider is configured', async ({ start }) => {
  const url = await start({ systemDb: unusedSystemDb });
  const response = await fetch(url, { method: 'POST', body: signedBody });

  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ error: { code: 'payment_provider_unavailable' } });
});

webhookTest(
  'returns 503 when the system database is unavailable',
  async ({ paymentProvider, start }) => {
    const url = await start({ paymentProvider });
    const response = await fetch(url, {
      method: 'POST',
      headers: paymentProvider.signMessage(Buffer.from(signedBody)),
      body: signedBody,
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: 'payment_provider_unavailable' },
    });
  },
);

webhookTest(
  'returns 500 when the database transaction fails',
  async ({ paymentProvider, start }) => {
    const transaction = vi.fn(async (): Promise<never> => {
      throw new Error('Database unavailable');
    });
    const url = await start({ paymentProvider, systemDb: { transaction } });
    const body = JSON.stringify({
      id: 'event-1',
      type: 'CHARGE_SUCCEEDED',
      reference: randomUUID(),
      amount: { cents: 11500, currency: 'ZAR' },
    });
    const response = await fetch(url, {
      method: 'POST',
      headers: paymentProvider.signMessage(Buffer.from(body)),
      body,
    });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: 'internal_error' } });
  },
);

webhookTest('routes only POST to the job applications handler', async ({ start }) => {
  const url = (await start()).replace(
    webhookPath,
    '/v1/jobs/11111111-1111-4111-8111-111111111111/applications',
  );
  const post = await fetch(url, { method: 'POST' });
  expect(post.status).toBe(401);
  expect(await post.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  const get = await fetch(url);
  expect(get.status).toBe(405);
  expect(get.headers.get('allow')).toBe('POST');
});

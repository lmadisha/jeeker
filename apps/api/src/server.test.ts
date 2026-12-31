import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { ServerResponse } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';

import type { ProviderEvent } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { DatabaseError } from 'pg';
import { describe, expect, onTestFinished, test, vi } from 'vitest';

import { DbError, type SystemDb, type Tx } from './db';
import { InMemoryLedgerRepository } from './ledger/ledger.repository.fake';

import { createApiServer } from './server';

vi.mock('./ledger/ledger.repository.postgres', async () => {
  const { InMemoryLedgerRepository: FakeLedger } = await import('./ledger/ledger.repository.fake');
  return {
    PostgresLedgerRepository: class extends FakeLedger {
      constructor() {
        super();
      }
    },
  };
});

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

/** Answers the webhook's queries from one booking row, and keeps the holds and late payments that are saved. */
function paymentDb(booking?: Record<string, unknown>) {
  const late: unknown[][] = [];
  let held = false;
  const query = vi.fn(async (statement: string, params: unknown[] = []) => {
    if (/pg_advisory_xact_lock/i.test(statement)) return { rows: [] };
    if (/from public\.ledger_entries/i.test(statement))
      return { rows: held ? [{ same: true, status: booking?.status }] : [] };
    if (/insert into public\.unmatched_charges/i.test(statement)) {
      late.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (/from public\.unmatched_charges/i.test(statement))
      return { rows: late.filter((row) => row[0] === params[0]).map(() => ({ same: true })) };
    if (/from public\.jobs j/i.test(statement))
      return { rows: [{ job: 'open', application: 'pending' }] };
    if (statement.trim().startsWith('select')) return { rows: booking ? [{ ...booking }] : [] };
    if (/update public\.bookings/i.test(statement)) {
      booking!.status = 'funded';
      held = true;
    }
    return { rows: [], rowCount: 1 };
  });
  const tx = { query: query as unknown as Tx['query'] };
  const systemDb: SystemDb = { transaction: (run) => run(tx) };
  return { systemDb, tx, query, late };
}

webhookTest(
  'acknowledges the original signed bytes and omits a malformed booking reference from the alarm',
  async ({ paymentProvider, start }) => {
    const { systemDb, late } = paymentDb();
    const url = await start({ paymentProvider, systemDb });
    const eventId = randomUUID();
    const reference = 'https://example.test/unexpected-reference';
    const body = signedBody.replace('event-1', eventId).replace('booking-1', reference);
    const headers = paymentProvider.signMessage(Buffer.from(body));
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(url, { method: 'POST', headers, body });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('');
      }
      expect(alarm.mock.calls).toEqual([
        ['Payment webhook alarm', 'ignored_unknown_booking', { eventId, bookingId: undefined }],
      ]);
      expect(late).toEqual([[eventId, reference, null, 11500, 'ZAR', 'unknown_booking']]);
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
    const { systemDb, tx, query, late } = paymentDb(booking);
    const append = vi.spyOn(InMemoryLedgerRepository.prototype, 'append');
    const url = await start({ paymentProvider, systemDb });
    const body = signedBody.replace('booking-1', booking.id);
    const headers = paymentProvider.signMessage(Buffer.from(body));

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(url, { method: 'POST', headers, body });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('');
      }

      // The second message is known from the ledger and saves nothing.
      expect(late).toEqual([]);
      expect(append).toHaveBeenCalledExactlyOnceWith(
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

for (const [name, bookingStatus, overrides, reason] of [
  ['cancelled booking', 'cancelled', {}, 'not_payable'],
  ['incorrect amount', 'awaiting_payment', { amount: { cents: 11499, currency: 'ZAR' } }, 'amount_mismatch'],
  ['incorrect currency', 'awaiting_payment', { amount: { cents: 11500, currency: 'USD' } }, 'amount_mismatch'],
  ['unknown booking', null, {}, 'unknown_booking'],
  ['failed charge', 'awaiting_payment', { type: 'CHARGE_FAILED' }, null],
] satisfies [string, string | null, Partial<ProviderEvent>, string | null][]) {
  webhookTest(`acknowledges a ${name} without funding`, async ({ paymentProvider, start }) => {
    const bookingId = randomUUID();
    const { systemDb, query, late } = paymentDb(
      bookingStatus
        ? { id: bookingId, status: bookingStatus, price_cents: '10000', fee_cents: '1500', currency: 'ZAR' }
        : undefined,
    );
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
      const sent = JSON.parse(body) as ProviderEvent;
      expect(late).toEqual(
        reason
          ? [['event-1', bookingId, reason === 'unknown_booking' ? null : bookingId,
              sent.amount.cents, sent.amount.currency, reason]]
          : [],
      );
      if (failed) expect(query).not.toHaveBeenCalled();
      else {
        expect(query).toHaveBeenCalledWith(expect.stringMatching(/for update/i), [bookingId]);
        expect(alarm.mock.calls[0]?.[2]).toEqual({ eventId: undefined, bookingId });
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

describe('the line in the log for a request that fails', () => {
  const phone = '+27000000001';

  /** An API whose session check runs `check`, and every line that it writes. */
  async function serve(check: () => Promise<never>) {
    const lines: unknown[][] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...line) => void lines.push(line));
    }
    const server = createApiServer({
      auth: { fixturePhone: check }, paymentProvider: new FakePaymentProvider(randomUUID()), systemDb: unusedSystemDb,
    }).listen(0, '127.0.0.1');
    onTestFinished(() => {
      vi.restoreAllMocks();
      server.close();
      server.closeAllConnections();
    });
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const call = (method: string, path: string, signal?: AbortSignal) =>
      fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { Authorization: 'Bearer fixture' }, signal });
    /** Resolves when the caller of the next request has left. */
    const left = async () => {
      const [, response] = await once(server, 'request') as [unknown, ServerResponse];
      await once(response, 'close');
    };
    return { lines, port, call, left };
  }

  test.each<[string, unknown, string]>([
    ['a database error', new DbError('23505', 'users_phone_key'), 'DbError 23505'],
    ['a database error that still has its text', Object.assign(
      new DatabaseError('duplicate key value violates unique constraint', 1, 'error'),
      { code: '23505', detail: `Key (phone)=(${phone}) already exists.` },
    ), 'error 23505'],
    ['a connection that breaks off', new Error('Connection terminated unexpectedly'), 'Error'],
    ['a database that is down', Object.assign(new Error('connect 10.0.0.1:5432'), { code: 'ECONNREFUSED' }), 'Error ECONNREFUSED'],
    ['a provider that refuses', Object.assign(new Error(`https://storage.invalid/${phone}?signed`), { code: 403 }), 'Error 403'],
    ['a bug', new TypeError(`${phone} is not a function`), 'TypeError'],
    ['a code that is a PIN', Object.assign(new Error('Wrong PIN'), { code: '123456' }), 'Error'],
    ['a thrown text', `No account for ${phone}`, 'string'],
  ])('names the kind of %s and nothing else about it', async (_name, error, kind) => {
    const { call, lines } = await serve(() => Promise.reject(error));
    expect((await call('GET', '/v1/me')).status).toBe(500);
    expect(lines).toEqual([[`Request failed: GET /v1/me (${kind})`]]);
  });

  test.each([
    ['DELETE', '/v1/me/devices/ExpoPushToken%5Bfixture%5D', '/v1/me/devices/{id}'],
    ['GET', `/v1/workers/${phone}/profile?lat=-33.92&lng=18.42`, '/v1/workers/{id}/profile'],
    ['GET', `/v1/jobs/open?phone=${phone}`, '/v1/jobs/open'],
  ])('leaves tokens, ids and the query out of the route: %s %s', async (method, path, route) => {
    const { call, lines } = await serve(() => Promise.reject(new Error('fixture')));
    expect((await call(method, path)).status).toBe(500);
    expect(lines).toEqual([[`Request failed: ${method} ${route} (Error)`]]);
  });

  test('is written when the caller has left before the work fails', async () => {
    let fail!: (error: Error) => void;
    const check = vi.fn(() => new Promise<never>((_resolve, reject) => { fail = reject; }));
    const { call, left, lines } = await serve(check);
    const caller = new AbortController();
    const gone = left();
    const answer = call('GET', '/v1/me', caller.signal);
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    caller.abort();
    await expect(answer).rejects.toThrow();
    await gone;
    fail(new DbError('57P01'));
    await setImmediate();
    expect(lines).toEqual([['Request failed: GET /v1/me (DbError 57P01)']]);
  });

  test('is not written for a caller who leaves halfway through sending', async () => {
    const { port, left, lines } = await serve(() => Promise.reject(new Error('fixture')));
    const gone = left();
    const socket = connect(port, '127.0.0.1');
    socket.write(`POST ${webhookPath} HTTP/1.1\r\nHost: fixture\r\nContent-Length: 100\r\n\r\nhalf`, () => socket.destroy());
    await gone;
    await setImmediate();
    expect(lines).toEqual([]);
  });
});

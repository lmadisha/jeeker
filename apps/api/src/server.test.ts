import { once } from 'node:events';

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

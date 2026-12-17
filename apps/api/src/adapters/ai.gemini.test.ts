import { afterEach, expect, test, vi } from 'vitest';
import { GeminiAiAdapter } from './ai.gemini';

afterEach(() => vi.unstubAllGlobals());

const reply = (text: string, status = 200) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status });

test('sends the key in a header, retries one 503 and maps numbered reasons back to ids', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response('busy', { status: 503 }))
    .mockResolvedValueOnce(reply(JSON.stringify([{ id: '1', reason: 'Close by' }, { id: '9', reason: 'Unknown' }])));
  vi.stubGlobal('fetch', fetch);
  const out = await new GeminiAiAdapter('k').jobReasons({
    jobs: [{ id: 'j1', category: 'Gardening', title: 'Mow', price_cents: 1000, currency: 'ZAR', distance_m: 100 }],
    worker: { categories: ['Gardening'] },
  });
  expect(out).toEqual({ j1: 'Close by' });
  expect(fetch).toHaveBeenCalledTimes(2);
  const [url, init] = fetch.mock.calls[0]!;
  expect(String(url)).not.toContain('k');
  expect(init.headers['x-goog-api-key']).toBe('k');
  expect(init.body).not.toContain('j1');
});

test('throws on a non-retryable error with the status only', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"echo":"prompt"}', { status: 400 })));
  await expect(new GeminiAiAdapter('k').draftNote({ category: 'c', title: 't', jobs_completed: 0, rating: null }))
    .rejects.toThrow(/^gemini 400$/);
});

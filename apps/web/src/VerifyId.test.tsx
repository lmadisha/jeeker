// @vitest-environment jsdom

import { getMe } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { VerifyIdView } from './VerifyId';

const t = en.verifyId;
const submittedAt = '2026-12-12T10:00:00.000Z';

async function render(run: (container: HTMLDivElement, show: (fetch: import('@jeeker/api-client').FetchLike) => Promise<void>) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await run(container, async (fetch) => {
      await act(async () => root.render(<VerifyIdView client={{ baseUrl: '', getToken: () => 'test', fetch }} />));
    });
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
}

test.each(['none', 'pending', 'approved', 'rejected'] as const)('shows the %s status and valid actions', async (status) => {
  await render(async (container, show) => {
    const rejectionReason = 'Both sides must be legible';
    await show(async () => ({
      ok: true, status: 200,
      json: async () => ({ idDocument: status === 'none' ? null : { status, submittedAt, rejectionReason: status === 'rejected' ? rejectionReason : null } }),
    }));
    expect(container.textContent).toContain(t[status]);
    expect(container.textContent?.includes(rejectionReason)).toBe(status === 'rejected');
    expect(container.textContent?.includes(t.uploadAgain)).toBe(status === 'rejected');
    expect(container.textContent?.includes(t.upload)).toBe(status === 'none');
    expect(container.querySelector('input[type=file]') !== null).toBe(status === 'none' || status === 'rejected');
  });
});

test('shows loading, handles offline status and retries', async () => {
  await render(async (container, show) => {
    let reject!: (error: Error) => void;
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise((_resolve, rejectLoad) => { reject = rejectLoad; }))
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ idDocument: null }) });
    await show(fetch);
    expect(container.textContent).toContain(t.loading);
    await act(async () => reject(new Error('offline')));
    expect(container.textContent).toContain(en.screenState.offline);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === t.retry)!;
    await act(async () => retry.click());
    expect(container.textContent).toContain(t.none);
  });
});

test('retries the same selected image and idempotency key after a network failure', async () => {
  await render(async (container, show) => {
    const image = new Blob(['synthetic jpeg'], { type: 'image/jpeg' });
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 100, height: 100, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(image));
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ idDocument: null }) })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ idDocument: { status: 'pending', submittedAt, rejectionReason: null } }) });
    await show(fetch);
    const input = container.querySelector('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['source'], 'fixture.png', { type: 'image/png' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(container.querySelector('[role=alert]')?.textContent).toContain(t.offline);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === t.retry)!;
    expect(retry.disabled).toBe(true);
    await act(async () => { await getMe({ baseUrl: '', getToken: () => null, fetch: async () => Response.json({}) }); });
    await act(async () => retry.click());
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[2]);
    expect(fetch.mock.calls[2]?.[0]).toBe('/v1/me/id-document');
    expect(container.textContent).toContain(t.pending);
  });
});

test('a photo refused for too many changes can be sent again without choosing it again', async () => {
  await render(async (container, show) => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 100, height: 100, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(new Blob(['jpeg'], { type: 'image/jpeg' })));
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ idDocument: null }) })
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => null })
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ idDocument: { status: 'pending', submittedAt, rejectionReason: null } }) });
    await show(fetch);
    const input = container.querySelector('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['source'], 'fixture.png', { type: 'image/png' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(container.querySelector('[role=alert]')?.textContent).toContain(en.errors.rate_limited);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === t.retry)!;
    await act(async () => retry.click());
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[2]);
    expect(container.textContent).toContain(t.pending);
  });
});

// @vitest-environment jsdom

import { getMe, type FetchLike } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { CertificatesView } from './Certificates';

const t = en.certificates;
const upload = en.verifyId;
const item = { id: 'requirement-1', name: 'Safety certificate', categoryName: 'Event setup', certificate: null };
const submittedAt = '2026-12-12T10:00:00.000Z';
const ok = (body: unknown, status = 200) => ({ ok: true, status, json: async () => body });

async function render(run: (container: HTMLDivElement, show: (fetch: FetchLike) => Promise<void>) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await run(container, (fetch) =>
      act(async () => root.render(<CertificatesView client={{ baseUrl: '', getToken: () => 'test', fetch }} />)));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
}

test.each(['none', 'pending', 'approved', 'rejected'] as const)('shows the requirement and %s status', async (status) => {
  await render(async (container, show) => {
    const rejectionReason = 'Photo was blurry';
    const certificate = status === 'none' ? null : { status, submittedAt, rejectionReason: status === 'rejected' ? rejectionReason : null };
    await show(async () => ok({ requirements: [{ ...item, certificate }] }));
    expect(container.textContent).toContain(item.name);
    expect(container.textContent).toContain(item.categoryName);
    expect(container.textContent).toContain(t[status]);
    expect(container.textContent?.includes(rejectionReason)).toBe(status === 'rejected');
    expect(container.querySelector('input[type=file]') !== null).toBe(status === 'none' || status === 'rejected');
  });
});

test('shows loading, handles offline and retries to the empty state', async () => {
  await render(async (container, show) => {
    let reject!: (error: Error) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }))
      .mockResolvedValue(ok({ requirements: [] }));
    await show(fetch);
    expect(container.textContent).toContain(t.loading);
    await act(async () => reject(new Error('offline')));
    expect(container.textContent).toContain(en.screenState.offline);
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === upload.retry)!.click());
    expect(container.textContent).toContain(t.empty);
  });
});

test('retries the selected image with the same key and shows pending on the matching row', async () => {
  await render(async (container, show) => {
    const image = new Blob(['synthetic jpeg'], { type: 'image/jpeg' });
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 100, height: 100, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(image));
    const fetch = vi.fn()
      .mockResolvedValueOnce(ok({ requirements: [item, { ...item, id: 'another', name: 'Trade certificate' }] }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(ok({ certificate: { status: 'pending', submittedAt, rejectionReason: null } }, 201));
    await show(fetch);
    const input = container.querySelector('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['source'], 'fixture.png', { type: 'image/png' })] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(container.querySelector('[role=alert]')?.textContent).toContain(upload.offline);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === upload.retry)!;
    expect(retry.disabled).toBe(true);
    await act(async () => { await getMe({ baseUrl: '', getToken: () => null, fetch: async () => Response.json({}) }); });
    await act(async () => retry.click());
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[2]);
    expect(fetch.mock.calls[2]?.[0]).toBe('/v1/me/certificates/requirement-1');
    expect(container.textContent).toContain(t.pending);
    expect(container.textContent).toContain(t.none);
  });
});

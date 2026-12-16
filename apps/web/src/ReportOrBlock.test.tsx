// @vitest-environment jsdom

import { getMe } from '@jeeker/api-client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { ReportForm } from './ReportOrBlock';

const targetId = '00000000-0000-4000-8000-000000000123';

function mount(token: string | null | undefined, id: string | undefined = targetId, targetType = 'user') {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<ReportForm token={token} targetType={targetType} targetId={id} />));
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

afterEach(() => vi.unstubAllGlobals());

test('requires details for Other and confirms an open report', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ report: { id: targetId, status: 'open' } }), { status: 201 }));
  vi.stubGlobal('fetch', fetcher);
  const { container, unmount } = mount('fixture', targetId, 'job');
  try {
    const send = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const other = container.querySelector<HTMLInputElement>('input[value="other"]')!;
    expect(send.disabled).toBe(true);
    act(() => other.click());
    expect(send.disabled).toBe(true);
    const details = container.querySelector('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(details, 'Something happened');
      details.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(send.disabled).toBe(false);
    await act(async () => send.click());
    expect(container.textContent).toContain('Thanks, our team will look at this');
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
      targetType: 'job', targetId, reason: 'other', details: 'Something happened',
    });
  } finally {
    unmount();
  }
});

test('shows sending and offline states, and retries without changing the idempotency key', async () => {
  let reject!: () => void;
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise((_, fail) => {
    reject = () => fail(new TypeError('offline'));
  })).mockResolvedValueOnce(new Response(JSON.stringify({ report: { id: targetId, status: 'open' } })));
  vi.stubGlobal('fetch', fetcher);
  const { container, unmount } = mount('fixture', targetId, 'job');
  try {
    act(() => container.querySelector<HTMLInputElement>('input[value="unsafe"]')!.click());
    const send = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => send().click());
    expect(send().disabled).toBe(true);
    expect(send().textContent).toContain('Sending');
    await act(async () => reject());
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/offline/i);
    expect(send().textContent).toBe('Try again');
    expect(send().disabled).toBe(true);
    await act(async () => { await getMe({ baseUrl: '', getToken: () => null, fetch: async () => Response.json({}) }); });
    await act(async () => send().click());
    expect(container.textContent).toContain('Thanks, our team will look at this');
    expect(fetcher.mock.calls[0]![1].headers['Idempotency-Key']).toBe(fetcher.mock.calls[1]![1].headers['Idempotency-Key']);
  } finally {
    unmount();
  }
});

test.each([
  [undefined, targetId, /Loading/i],
  [null, targetId, /sign in/i],
  ['fixture', '', /could not find/i],
] as const)('shows a session or missing-target state before rendering the form', (token, id, message) => {
  const { container, unmount } = mount(token, id);
  try {
    expect(container.textContent).toMatch(message);
    expect(container.querySelector('form')).toBeNull();
  } finally {
    unmount();
  }
});

test('loads a user block, rolls back an offline toggle, then retries it and can unblock', async () => {
  let load!: (response: Response) => void;
  let reject!: () => void;
  const fetcher = vi.fn()
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { load = resolve; }))
    .mockImplementationOnce(() => new Promise((_, fail) => { reject = () => fail(new TypeError('offline')); }))
    .mockResolvedValueOnce(Response.json({ blocked: true }))
    .mockResolvedValueOnce(Response.json({ blocked: false }));
  vi.stubGlobal('fetch', fetcher);
  const { container, unmount } = mount('fixture');
  const control = () => container.querySelector<HTMLInputElement>('[role="switch"]')!;
  try {
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);
    await act(async () => {});
    await act(async () => load(Response.json({ blocked: false })));
    expect(control().checked).toBe(false);
    expect(control().labels?.[0]?.textContent).toContain('Block this person');
    await act(async () => control().click());
    expect(control().checked).toBe(true);
    expect(control().disabled).toBe(true);
    await act(async () => reject());
    expect(control().checked).toBe(false);
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/offline/i);
    expect(control().disabled).toBe(true);
    await act(async () => { await getMe({ baseUrl: '', getToken: () => null, fetch: async () => Response.json({}) }); });
    await act(async () => control().click());
    expect(control().checked).toBe(true);
    await act(async () => control().click());
    expect(control().checked).toBe(false);
    expect(fetcher.mock.calls.map((call) => [call[0].split('/v1')[1], call[1].method])).toEqual(
      ['GET', 'PUT', 'PUT', 'DELETE'].map((method) => ['/blocks/' + targetId, method]),
    );
    expect(fetcher.mock.calls[1]![1].headers['Idempotency-Key']).toBe(fetcher.mock.calls[2]![1].headers['Idempotency-Key']);
  } finally {
    unmount();
  }
});

test('lets the user retry a failed block status read and shows an existing block', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ blocked: true })));
  const { container, unmount } = mount('fixture');
  try {
    await act(async () => {});
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/offline/i);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Try again')!;
    await act(async () => retry.click());
    expect(container.querySelector<HTMLInputElement>('[role="switch"]')?.checked).toBe(true);
  } finally {
    unmount();
  }
});

test('job reports omit the block switch and never read block status', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const { container, unmount } = mount('fixture', targetId, 'job');
  try {
    expect(container.querySelector('[role="switch"]')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});

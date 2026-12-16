// @vitest-environment jsdom

import { getMe } from '@jeeker/api-client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { HelpScreen } from './Help';

function mount(token: string | null | undefined) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<HelpScreen token={token} />));
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

function type(element: HTMLElement, value: string, proto: object, type: 'input' | 'change') {
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(type, { bubbles: true }));
  });
}

afterEach(() => vi.unstubAllGlobals());

test('shows the questions with the configured numbers and no raw placeholders', () => {
  const { container, unmount } = mount(null);
  try {
    expect(container.querySelectorAll('details').length).toBeGreaterThanOrEqual(8);
    expect(container.textContent).not.toMatch(/\{\w+\}/);
    expect(container.textContent).toContain('Sign in to send a support request.');
  } finally {
    unmount();
  }
});

test('validates, sends the request and retries with the same key after a failure', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ request: { id: 'r1' } }), { status: 201 }));
  vi.stubGlobal('fetch', fetcher);
  const { container, unmount } = mount('fixture');
  try {
    const send = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => send().click());
    expect(container.textContent).toContain('Choose a category.');
    expect(fetcher).not.toHaveBeenCalled();

    type(container.querySelector('select')!, 'payment', HTMLSelectElement.prototype, 'change');
    await act(async () => send().click());
    expect(container.textContent).toMatch(/Enter a message of up to 2000 characters/);

    type(container.querySelector('textarea')!, ' Where is my refund? ', HTMLTextAreaElement.prototype, 'input');
    await act(async () => send().click());
    expect(container.textContent).toContain('You’re offline');
    expect(send().disabled).toBe(true);
    await act(async () => { await getMe({ baseUrl: '', getToken: () => null, fetch: async () => Response.json({}) }); });
    await act(async () => send().click());
    expect(container.textContent).toContain('Your request was sent to the support team.');
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({ category: 'payment', message: 'Where is my refund?' });
    expect(fetcher.mock.calls[0]![1].headers['Idempotency-Key']).toBe(fetcher.mock.calls[1]![1].headers['Idempotency-Key']);
  } finally {
    unmount();
  }
});

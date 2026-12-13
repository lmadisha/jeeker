// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const createdAt = '2026-12-12T08:00:00Z';
const item = { id: 'case', title: 'Mow the lawn', createdAt };
const dispute = {
  id: item.id, createdAt, reason: 'The work is incomplete.',
  booking: { id: 'booking', title: item.title, priceCents: 10000, feeCents: 1500, currency: 'ZAR',
    startsAt: createdAt, fundedAt: createdAt, status: 'disputed', clientFirstName: 'Ari', workerFirstName: 'Sam' },
  messages: [{ id: 'message', sender: 'worker', body: 'I finished the front lawn.', createdAt }],
  ledger: [{ id: 'hold', type: 'hold', amountCents: 11500, currency: 'ZAR', createdAt }],
  evidence: [{ url: 'https://fixture.invalid/photo' }], resolution: null,
};
const reply = (body: unknown) => new Response(JSON.stringify(body));

test.each([
  ['Release', ['R0.00', 'R100.00', 'R15.00'], { decision: 'release' }],
  ['Refund', ['R115.00', 'R0.00'], { decision: 'refund' }],
  ['Split', ['R64.99', 'R35.01', 'R15.00'], { decision: 'split', workerCents: 3501 }],
])('finance reviews the detail and confirms %s with the exact amounts', async (choice, amounts, body) => {
  const div = document.createElement('div');
  document.body.append(div);
  const root = createRoot(div);
  const fetch = vi.fn().mockResolvedValueOnce(reply({ id: 'staff', admin_level: 'finance', suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { openDisputes: 1, jobsInReview: 0, pendingVerifications: 0 } }))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(reply({ disputes: [item] }))
    .mockResolvedValueOnce(reply({ dispute }))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(reply({ resolution: { decision: body.decision } }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  const click = async (label: string) => {
    const button = [...div.querySelectorAll('button')].find((node) => node.textContent === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(<AdminApp />));
    await click('Open disputes');
    expect(div.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    await click('Review Mow the lawn');
    expect(div.textContent).toContain(dispute.messages[0]!.body);
    expect(div.textContent).toContain(dispute.reason);
    expect(div.textContent).toContain('R115.00');
    expect(div.querySelector('a')?.href).toBe(dispute.evidence[0]!.url);
    await click(choice);
    if (choice === 'Split') {
      await click('Review decision');
      expect(div.querySelector('[role=alert]')).toBeTruthy();
      const input = div.querySelector('input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '3501');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    await click('Review decision');
    const confirmation = div.querySelector('[aria-labelledby=dispute-confirm-title]');
    for (const amount of amounts) expect(confirmation?.textContent).toContain(amount);
    expect(fetch).toHaveBeenCalledTimes(5);
    await click('Confirm decision');
    expect(div.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await click('Try again');
    expect(fetch.mock.calls[5]).toEqual(fetch.mock.calls[6]);
    expect(JSON.parse(String(fetch.mock.calls[5]?.[1]?.body))).toEqual(body);
    expect(div.textContent).toContain('No open disputes');
  } finally {
    await act(async () => root.unmount());
    div.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

// The admin console owns A-02. This browser test is the only cross-app import.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports, import-x/no-restricted-paths
import { AdminApp } from '../../admin/src/AdminApp';

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

test('opens the finance alert, recovers from offline and lists the mismatch', async () => {
  sessionStorage.setItem('jeeker-admin-session', 'finance-session');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
  const api = vi.fn<typeof fetch>()
    .mockImplementationOnce(() => reply({ id: 'finance', first_name: 'Demi', admin_level: 'finance', suspended: false }))
    .mockImplementationOnce(() => reply({
      queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0 },
      paymentAlerts: { date: '2026-12-11', differenceCount: 1, status: 'differences' },
    }))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockImplementationOnce(() => reply({
      run: {
        date: '2026-12-11', status: 'differences', checked: 1, differenceCount: 1,
        periodFrom: '2026-12-11T00:00:00.000Z', periodTo: '2026-12-12T00:00:00.000Z',
      },
      differences: [{ id: 'difference', kind: 'amount_mismatch', reference: 'booking-121', ledgerCents: 1000, providerCents: 900, currency: 'ZAR' }],
    }));
  vi.stubGlobal('fetch', api);
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(<AdminApp />));
    expect(container.textContent).toContain('2026-12-11');
    await click('Payment alerts');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('Amount mismatch');
    expect(container.textContent).toContain('booking-121');
    expect(api.mock.calls[3]?.[0]).toBe('/v1/admin/reconciliation/latest');
  } finally {
    await act(async () => root.unmount());
  }
});

// @vitest-environment jsdom

import { ApiError } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { ConfirmHire } from './ConfirmHire';

const preview = {
  price_cents: 100000,
  currency: 'ZAR' as const,
  worker: { id: 'worker', first_name: 'Lebo', photo_url: null, id_verified: true },
};

const button = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent === label)!;

async function render(
  run: (key: string) => Promise<{ checkout_url: string }>,
  verify: (container: HTMLDivElement, openCheckout: ReturnType<typeof vi.fn>, scrolled: ReturnType<typeof vi.fn>) => Promise<void>,
  price_cents = preview.price_cents,
) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const openCheckout = vi.fn();
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled; // jsdom has none
  try {
    await act(async () =>
      root.render(<ConfirmHire title={null} back={<a href="/back">Back</a>} preview={{ ...preview, price_cents }}
        onHire={run} onCheckout={openCheckout} />),
    );
    await verify(container, openCheckout, scrolled);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
}

test('shows the worker and amounts and opens checkout after one request for two taps', async () => {
  const url = 'https://payments.invalid/checkout';
  let finish!: (result: { checkout_url: string }) => void;
  const hire = vi.fn(
    () =>
      new Promise<{ checkout_url: string }>((resolve) => {
        finish = resolve;
      }),
  );
  await render(hire, async (container, openCheckout) => {
    expect(container.textContent).toContain('Lebo');
    for (const amount of [/R1,000(?![.,]?\d)/, /R150(?![.,]?\d)/, /R1,150(?![.,]?\d)/])
      expect(container.textContent).toMatch(amount);
    expect(container.textContent).toContain('Cancel within 10 minutes of paying');
    expect(container.textContent).not.toMatch(/\{\w+\}/);
    const pay = button(container, 'Pay R1,150');
    await act(async () => {
      pay.click();
      pay.click();
    });
    expect(pay.disabled).toBe(true);
    expect(pay.textContent).toBe('Opening checkout…');
    expect(hire).toHaveBeenCalledTimes(1);
    await act(async () => finish({ checkout_url: url }));
    expect(openCheckout).toHaveBeenCalledExactlyOnceWith(url);
  });
});

test.each([
  [150000, 'R1,500', 'R225', 'R1,725'],
  [15000, 'R150', 'R22.50', 'R172.50'],
])('the one main button stays in view and says the sum of the amounts (%i cents)', async (price, job, fee, total) => {
  await render(
    async () => ({ checkout_url: '/checkout' }),
    async (container) => {
      const buttons = container.querySelectorAll('button');
      expect(buttons).toHaveLength(1);
      expect(buttons[0]!.textContent).toBe(`Pay ${total}`);
      expect(buttons[0]!.closest('.jk-action-button')).not.toBeNull();
      const summary = container.querySelector('.jk-action-summary dl')!;
      expect([...summary.querySelectorAll('dd')].map((item) => item.textContent)).toEqual([job, fee, total]);
      // The same block, for where there is no right-hand column.
      expect(container.querySelector('.jk-screen-body .jk-no-column')!.innerHTML).toBe(summary.outerHTML);
    },
    price,
  );
});

test('shows the hire conflict without opening checkout', async () => {
  await render(
    async () => {
      throw new ApiError(409, 'invalid_state', 'Conflict');
    },
    async (container, openCheckout) => {
      await act(async () => button(container, 'Pay R1,150').click());
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'This job already has a hire',
      );
      expect(openCheckout).not.toHaveBeenCalled();
    },
  );
});

test('a blocked hire offers no retry', async () => {
  await render(
    async () => {
      throw new ApiError(409, 'blocked', 'Blocked');
    },
    async (container, openCheckout) => {
      await act(async () => button(container, 'Pay R1,150').click());
      expect(container.querySelector('.jk-screen-body [role="alert"]')).not.toBeNull();
      expect(container.querySelector('button')).toBeNull();
      expect(openCheckout).not.toHaveBeenCalled();
    },
  );
});

test('shows an offline error and retries with the original key', async () => {
  const hire = vi
    .fn<(key: string) => Promise<{ checkout_url: string }>>()
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'))
    .mockResolvedValueOnce({ checkout_url: 'https://payments.invalid/checkout' });
  await render(hire, async (container, openCheckout, scrolled) => {
    await act(async () => button(container, 'Pay R1,150').click());
    const alert = container.querySelector('.jk-screen-body [role="alert"]')!;
    expect(alert.textContent).toContain('Check your connection');
    expect(alert.parentElement!.nextElementSibling!.textContent).toBe('Back');
    expect(scrolled).toHaveBeenCalledOnce();
    expect(scrolled.mock.contexts[0]).toBe(alert.parentElement);
    await act(async () => button(container, 'Try again').click());
    expect(hire.mock.calls[1]).toEqual(hire.mock.calls[0]);
    expect(openCheckout).toHaveBeenCalledTimes(1);
  });
});

test.each([
  ['the client e-mail', new ApiError(403, 'email_unverified', 'Unverified'), en.errors.email_unverified, ['Try again']],
  ['the worker e-mail', new ApiError(403, 'email_unverified', 'Unverified', { party: 'worker' }), en.email.workerUnverified, []],
  ['the ID', new ApiError(403, 'id_not_verified', 'Unverified'), en.notVerified.body, []],
])('the card about %s stands in the content and comes into view', async (_, failure, message, buttons) => {
  await render(
    async () => {
      throw failure;
    },
    async (container, _openCheckout, scrolled) => {
      await act(async () => button(container, 'Pay R1,150').click());
      const block = scrolled.mock.contexts[0] as HTMLElement;
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
      expect(block.closest('.jk-screen-body')).not.toBeNull();
      expect(block.textContent).toContain(message);
      expect(block.nextElementSibling!.textContent).toBe('Back');
      expect([...container.querySelectorAll('.jk-action-button button')].map((item) => item.textContent)).toEqual(buttons);
    },
  );
});

test('shows the payment provider error and keeps the client on the page', async () => {
  await render(
    async () => {
      throw new ApiError(502, 'payment_provider_unavailable', 'Unavailable');
    },
    async (container, openCheckout) => {
      await act(async () => button(container, 'Pay R1,150').click());
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'Checkout is temporarily unavailable',
      );
      expect(openCheckout).not.toHaveBeenCalled();
    },
  );
});

// @vitest-environment jsdom

import { ApiError } from '@jeeker/api-client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { ConfirmHire } from './ConfirmHire';

const preview = {
  price_cents: 100000,
  currency: 'ZAR' as const,
  worker: { id: 'worker', first_name: 'Lebo', photo_url: null, id_verified: true },
};

async function render(
  run: (key: string) => Promise<{ checkout_url: string }>,
  verify: (container: HTMLDivElement, openCheckout: ReturnType<typeof vi.fn>) => Promise<void>,
) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const openCheckout = vi.fn();
  try {
    await act(async () =>
      root.render(<ConfirmHire preview={preview} onHire={run} onCheckout={openCheckout} />),
    );
    await verify(container, openCheckout);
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
    const button = container.querySelector('button')!;
    expect(button.textContent).toContain('Hire and pay');
    await act(async () => {
      button.click();
      button.click();
    });
    expect(button.disabled).toBe(true);
    expect(hire).toHaveBeenCalledTimes(1);
    await act(async () => finish({ checkout_url: url }));
    expect(openCheckout).toHaveBeenCalledExactlyOnceWith(url);
  });
});

test('shows the hire conflict without opening checkout', async () => {
  await render(
    async () => {
      throw new ApiError(409, 'invalid_state', 'Conflict');
    },
    async (container, openCheckout) => {
      await act(async () => container.querySelector('button')!.click());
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
      await act(async () => container.querySelector('button')!.click());
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(container.textContent).not.toContain('Try again');
      expect(openCheckout).not.toHaveBeenCalled();
    },
  );
});

test('shows an offline error and retries with the original key', async () => {
  const hire = vi
    .fn<(key: string) => Promise<{ checkout_url: string }>>()
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'))
    .mockResolvedValueOnce({ checkout_url: 'https://payments.invalid/checkout' });
  await render(hire, async (container, openCheckout) => {
    await act(async () => container.querySelector('button')!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Check your connection',
    );
    await act(async () => container.querySelector('button')!.click());
    expect(hire.mock.calls[1]).toEqual(hire.mock.calls[0]);
    expect(openCheckout).toHaveBeenCalledTimes(1);
  });
});

test('shows the payment provider error and keeps the client on the page', async () => {
  await render(
    async () => {
      throw new ApiError(502, 'payment_provider_unavailable', 'Unavailable');
    },
    async (container, openCheckout) => {
      await act(async () => container.querySelector('button')!.click());
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'Checkout is temporarily unavailable',
      );
      expect(openCheckout).not.toHaveBeenCalled();
    },
  );
});

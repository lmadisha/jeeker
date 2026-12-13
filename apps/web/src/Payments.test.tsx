// @vitest-environment jsdom

import { getPaymentReceipt, listPayments } from '@jeeker/api-client';
import type { PaymentItem, PaymentReceipt } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';

import { PaymentReceiptPage, PaymentsPage, PaymentsView, ReceiptView } from './Payments';

vi.mock('@jeeker/api-client', async (load) => ({
  ...(await load<typeof import('@jeeker/api-client')>()), listPayments: vi.fn(), getPaymentReceipt: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'charge-id' }) }));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));

const charge: PaymentItem = {
  id: 'charge-id', kind: 'charge', bookingId: 'booking-id', jobTitle: 'Set out tables', workerFirstName: 'Thandi',
  amountCents: 11500, currency: 'ZAR', createdAt: '2030-01-01T10:00:00.000Z',
};
const refund: PaymentItem = { ...charge, id: 'refund-id', kind: 'refund', amountCents: 5000 };
const receipt: PaymentReceipt = {
  receiptNumber: 'JK-AAAAAAAA', kind: 'charge', date: charge.createdAt, jobTitle: 'Set out tables', workerFirstName: 'Thandi',
  bookingId: 'booking-id', amountCents: 11500, currency: 'ZAR', serviceFeeCents: 1500,
};

afterEach(() => vi.clearAllMocks());

test('shows loading, empty, offline and error states', () => {
  const render = (props: Parameters<typeof PaymentsView>[0]) => renderToStaticMarkup(<PaymentsView {...props} />);
  expect(render({})).toContain('Loading payments');
  expect(render({ payments: [] })).toContain('No payments yet');
  expect(render({ error: 'network_error', onRetry: () => {} })).toContain('Could not connect. Check your connection and try again.');
  expect(render({ error: 'unknown', onRetry: () => {} })).toContain('Could not load your payments');
});

test('lists charges and refunds with badges, amounts and a link to each receipt', () => {
  const html = renderToStaticMarkup(<PaymentsView payments={[refund, charge]} />);
  for (const content of ['>Refund<', '>Charge<', 'R50.00', 'R115.00', 'Set out tables', 'href="/payments/refund-id"', 'href="/payments/charge-id"']) {
    expect(html).toContain(content);
  }
});

test('the receipt shows its details, the fee for a charge and a print button; states cover loading, offline, missing', () => {
  const html = renderToStaticMarkup(<ReceiptView receipt={receipt} />);
  for (const content of ['JK-AAAAAAAA', 'Thandi', 'booking-id', 'Includes service fee', 'R15.00', 'Amount paid', 'R115.00', 'Print receipt']) {
    expect(html).toContain(content);
  }
  expect(html).toContain('@media print');
  const refundHtml = renderToStaticMarkup(<ReceiptView receipt={{ ...receipt, kind: 'refund' } as PaymentReceipt} />);
  expect(refundHtml).toContain('Amount refunded');
  expect(renderToStaticMarkup(<ReceiptView />)).toContain('Loading receipt');
  expect(renderToStaticMarkup(<ReceiptView error="network_error" onRetry={() => {}} />)).toContain('Could not connect. Check your connection and try again.');
  expect(renderToStaticMarkup(<ReceiptView error="not_found" onRetry={() => {}} />)).toContain('could not be found');
  expect(renderToStaticMarkup(<ReceiptView error="unknown" onRetry={() => {}} />)).toContain('Could not load this receipt');
});

async function mount(node: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(node));
  return container;
}

test('the page loads the payments for the signed-in client', async () => {
  vi.mocked(listPayments).mockResolvedValue([charge]);
  const container = await mount(<PaymentsPage />);
  expect(container.textContent).toContain('R115.00');
});

test('opening a receipt loads it and Print calls window.print', async () => {
  vi.mocked(getPaymentReceipt).mockResolvedValue(receipt);
  const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
  const container = await mount(<PaymentReceiptPage />);
  expect(getPaymentReceipt).toHaveBeenCalledWith(expect.anything(), 'charge-id');
  expect(container.textContent).toContain('JK-AAAAAAAA');
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Print receipt')!;
  await act(async () => button.click());
  expect(print).toHaveBeenCalledOnce();
});

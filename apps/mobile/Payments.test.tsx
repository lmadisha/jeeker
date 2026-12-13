// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { getPaymentReceipt, listPayments } from '@jeeker/api-client';
import type { PaymentItem, PaymentReceipt } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { PaymentReceiptPage, PaymentsPage, PaymentsView, ReceiptView } from './src/Payments';

// Use the existing web test renderer without adding a mobile runtime dependency.
const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client');

vi.mock('@jeeker/api-client', async (load) => ({
  ...(await load<typeof import('@jeeker/api-client')>()), listPayments: vi.fn(), getPaymentReceipt: vi.fn(),
}));
vi.mock('expo-router', () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: 'charge-id' }),
}));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./src/signin/ui', () => ({
  useTheme: () => ({ colours: {} }),
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  ErrorText: ({ children }: { children: ReactNode }) => <p role="alert">{children}</p>,
  Button: ({ label, onPress }: { label: string; onPress?: () => void }) => <button onClick={onPress}>{label}</button>,
}));
vi.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Pressable: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  FlatList: ({ data, renderItem, ListEmptyComponent }: {
    data: unknown[]; renderItem: (x: { item: unknown }) => ReactNode; ListEmptyComponent: ReactNode;
  }) => <div>{data.length ? data.map((item, i) => <div key={i}>{renderItem({ item })}</div>) : ListEmptyComponent}</div>,
}));

const charge: PaymentItem = {
  id: 'charge-id', kind: 'charge', bookingId: 'booking-id', jobTitle: 'Set out tables', workerFirstName: 'Thandi',
  amountCents: 11500, currency: 'ZAR', createdAt: '2030-01-01T10:00:00.000Z',
};
const receipt: PaymentReceipt = {
  receiptNumber: 'JK-AAAAAAAA', kind: 'charge', date: charge.createdAt, jobTitle: 'Set out tables', workerFirstName: 'Thandi',
  bookingId: 'booking-id', amountCents: 11500, currency: 'ZAR', serviceFeeCents: 1500,
};

afterEach(() => vi.clearAllMocks());

async function mount(node: ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  await act(async () => createRoot(container).render(node));
  return container;
}

test('shows loading, empty, offline and error states', async () => {
  expect((await mount(<PaymentsView />)).textContent).toContain('Loading payments');
  expect((await mount(<PaymentsView payments={[]} />)).textContent).toContain('No payments yet');
  expect((await mount(<PaymentsView error="network_error" onRetry={() => {}} />)).textContent).toContain('Could not connect. Check your connection and try again.');
  expect((await mount(<PaymentsView error="unknown" onRetry={() => {}} />)).textContent).toContain('Could not load your payments');
  expect((await mount(<ReceiptView error="not_found" />)).textContent).toContain('could not be found');
});

test('lists a charge and a refund with badges and amounts', async () => {
  const container = await mount(<PaymentsView payments={[{ ...charge, id: 'r', kind: 'refund', amountCents: 5000 }, charge]} />);
  for (const content of ['Refund', 'Charge', 'R50.00', 'R115.00', 'Set out tables']) expect(container.textContent).toContain(content);
});

test('the pages load the payments and the receipt for the signed-in client', async () => {
  vi.mocked(listPayments).mockResolvedValue([charge]);
  expect((await mount(<PaymentsPage />)).textContent).toContain('R115.00');
  vi.mocked(getPaymentReceipt).mockResolvedValue(receipt);
  const container = await mount(<PaymentReceiptPage />);
  expect(getPaymentReceipt).toHaveBeenCalledWith(expect.anything(), 'charge-id');
  for (const content of ['JK-AAAAAAAA', 'Includes service fee', 'R15.00', 'Amount paid']) expect(container.textContent).toContain(content);
});

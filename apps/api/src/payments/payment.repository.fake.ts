import { receiptNumber, type PaymentItem, type PaymentReceipt } from '@jeeker/shared';

import type { PaymentRepository } from './payment.repository';

export interface FakePayment extends PaymentItem {
  clientId: string;
  serviceFeeCents?: number;
}

export class InMemoryPaymentRepository implements PaymentRepository {
  constructor(readonly payments: FakePayment[] = []) {}

  async list(clientId: string): Promise<PaymentItem[]> {
    return this.payments
      .filter((payment) => payment.clientId === clientId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .map(({ id, kind, bookingId, jobTitle, workerFirstName, amountCents, currency, createdAt }) => ({
        id, kind, bookingId, jobTitle, workerFirstName, amountCents, currency, createdAt,
      }));
  }

  async receipt(clientId: string, id: string): Promise<PaymentReceipt | null> {
    const payment = this.payments.find((p) => p.id === id && p.clientId === clientId);
    if (!payment) return null;
    return {
      receiptNumber: receiptNumber(payment.id),
      kind: payment.kind,
      date: payment.createdAt,
      jobTitle: payment.jobTitle,
      workerFirstName: payment.workerFirstName,
      bookingId: payment.bookingId,
      amountCents: payment.amountCents,
      currency: payment.currency,
      ...(payment.kind === 'charge' && payment.serviceFeeCents !== undefined && { serviceFeeCents: payment.serviceFeeCents }),
    };
  }
}

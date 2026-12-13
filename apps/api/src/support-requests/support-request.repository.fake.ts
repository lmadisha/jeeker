import { randomUUID } from 'node:crypto';

import type { CreateSupportRequest, SupportRequest } from '@jeeker/shared';

import type { SupportRequestRepository } from './support-request.repository';

export class InMemorySupportRequestRepository implements SupportRequestRepository {
  private readonly rows = new Map<string, SupportRequest>();

  private readonly closeKeys = new Map<string, string>();

  constructor(private readonly bookingParties: ReadonlyMap<string, readonly string[]> = new Map()) {}

  async create(userId: string, key: string, { category, message, bookingId }: CreateSupportRequest) {
    if (bookingId && !this.bookingParties.get(bookingId)?.includes(userId)) return 'not_found' as const;
    const rowKey = JSON.stringify([userId, key]);
    const existing = this.rows.get(rowKey);
    if (existing) {
      if (existing.category !== category || existing.message !== message || existing.bookingId !== (bookingId ?? null)) {
        return 'idempotency_conflict' as const;
      }
      return { request: { ...existing, status: 'open' as const, closedAt: null, closedBy: null }, replayed: true };
    }
    const request: SupportRequest = {
      id: randomUUID(), userId, category, message, bookingId: bookingId ?? null,
      status: 'open', createdAt: new Date().toISOString(), closedAt: null, closedBy: null,
    };
    this.rows.set(rowKey, request);
    return { request, replayed: false };
  }

  async listMine(userId: string) {
    return [...this.rows.values()].filter((row) => row.userId === userId).reverse();
  }

  async listForStaff() {
    return [...this.rows.values()].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')
      || a.createdAt.localeCompare(b.createdAt));
  }

  async close(userId: string, id: string, closeKey: string) {
    for (const [key, row] of this.rows) {
      if (row.id !== id) continue;
      if (row.userId === userId) return 'forbidden' as const;
      const replayKey = JSON.stringify([userId, closeKey]);
      const prior = this.closeKeys.get(replayKey);
      if (prior && prior !== id) return 'idempotency_conflict' as const;
      if (row.status === 'closed') return { request: row, replayed: prior === id };
      const closed = { ...row, status: 'closed' as const, closedAt: new Date().toISOString(), closedBy: userId };
      this.rows.set(key, closed);
      this.closeKeys.set(replayKey, id);
      return { request: closed, replayed: false };
    }
    return 'not_found' as const;
  }
}

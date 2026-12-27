import { randomUUID } from 'node:crypto';

import { OFFERING_MEDIA_MAX_ITEMS, type Category, type Offering, type OfferingInput, type OfferingMedia } from '@jeeker/shared';

import { normalizeAvailability } from './offering.input';
import type { OfferingMediaAdd, OfferingMediaRow, OfferingRepository, OfferingSave } from './offering.repository';

export type SavedOffering = Omit<Offering, 'availability'> & {
  worker_id: string;
  availability: unknown;
};

const publicRow = (row: SavedOffering): Offering => {
  const offering: Omit<SavedOffering, 'worker_id'> & { worker_id?: string } = structuredClone(row);
  delete offering.worker_id;
  return { ...offering, availability: normalizeAvailability(offering.availability) };
};

/** Fake for tests and local development without a database. Never imported by the production entry. */
export class InMemoryOfferingRepository implements OfferingRepository {
  readonly offerings: SavedOffering[] = [];
  private readonly media: (OfferingMediaRow & { offering_id: string })[] = [];
  private readonly pending = new Map<string, number>();

  constructor(private readonly categories: (Omit<Category, 'requirements'> & { is_active?: boolean })[] = []) {}

  async list(workerId: string) {
    return this.offerings
      .filter((o) => o.worker_id === workerId)
      .sort((a, b) => a.category_name.localeCompare(b.category_name))
      .map(publicRow);
  }

  async findOfferingId(workerId: string, categoryId: string) {
    return this.offerings.find((o) => o.worker_id === workerId && o.category_id === categoryId)?.id;
  }

  async listMedia(_viewerId: string, workerId: string, activeOnly: boolean) {
    const ids = new Set(this.offerings.filter((o) => o.worker_id === workerId && (!activeOnly || o.is_active)).map((o) => o.id));
    return this.media.filter((m) => ids.has(m.offering_id)).map(({ id, kind, file_path, category_id }) => ({
      id, kind, file_path, category_id,
    }));
  }

  async addMedia(workerId: string, offeringId: string, kind: OfferingMedia['kind'], store: () => Promise<string>): Promise<OfferingMediaAdd> {
    const offering = this.offerings.find((o) => o.worker_id === workerId && o.id === offeringId);
    if (!offering) return 'not_found';
    const pending = this.pending.get(offeringId) ?? 0;
    if (this.media.filter((m) => m.offering_id === offeringId).length + pending >= OFFERING_MEDIA_MAX_ITEMS) {
      return 'media_limit_reached';
    }
    this.pending.set(offeringId, pending + 1);
    try {
      const media = { id: randomUUID(), kind, file_path: await store(), category_id: offering.category_id };
      this.media.push({ ...media, offering_id: offeringId });
      return media;
    } finally {
      const remaining = this.pending.get(offeringId)! - 1;
      if (remaining) this.pending.set(offeringId, remaining);
      else this.pending.delete(offeringId);
    }
  }

  async removeMedia(workerId: string, categoryId: string, mediaId: string) {
    const offeringId = await this.findOfferingId(workerId, categoryId);
    const index = this.media.findIndex((m) => m.id === mediaId && m.offering_id === offeringId);
    if (index === -1) return false;
    this.media.splice(index, 1);
    return true;
  }

  async save(workerId: string, categoryId: string, input: OfferingInput): Promise<OfferingSave> {
    const category = this.categories.find((c) => c.id === categoryId && c.is_active !== false);
    if (!category) return 'not_found';
    const found = this.offerings.find(
      (o) => o.worker_id === workerId && o.category_id === categoryId,
    );
    const { is_active, ...rest } = structuredClone(input);
    const saved: SavedOffering = found
      ? Object.assign(found, rest, { is_active: is_active ?? found.is_active })
      : {
          ...rest,
          id: randomUUID(),
          worker_id: workerId,
          category_id: categoryId,
          category_name: category.name,
          is_active: is_active ?? true,
          jobs_completed: 0,
          rating_avg: null,
        };
    if (!found) this.offerings.push(saved);
    return { offering: publicRow(saved), created: !found };
  }
}

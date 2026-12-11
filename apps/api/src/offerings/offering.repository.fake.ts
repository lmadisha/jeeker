import { randomUUID } from 'node:crypto';

import type { Category, Offering, OfferingInput } from '@jeeker/shared';

import { normalizeAvailability } from './offering.input';
import type { OfferingRepository, OfferingSave } from './offering.repository';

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

  constructor(private readonly categories: (Category & { is_active?: boolean })[] = []) {}

  async list(workerId: string) {
    return this.offerings
      .filter((o) => o.worker_id === workerId)
      .sort((a, b) => a.category_name.localeCompare(b.category_name))
      .map(publicRow);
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

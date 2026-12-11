import type { Offering, OfferingInput } from '@jeeker/shared';

export type OfferingSave = { offering: Offering; created: boolean } | 'not_found';

/**
 * The Postgres version runs each call as the signed-in worker, so the row-level security policies
 * on offerings apply. Callers pass only the authenticated user's own id. Statistics are never written.
 */
export interface OfferingRepository {
  /** The worker's own offerings, active and paused, by category name. */
  list(workerId: string): Promise<Offering[]>;
  /** Creates or replaces the offering. 'not_found' when the category is unknown or inactive. */
  save(workerId: string, categoryId: string, input: OfferingInput): Promise<OfferingSave>;
}

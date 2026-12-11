import type { Offering, OfferingInput, OfferingMedia } from '@jeeker/shared';

export type OfferingSave = { offering: Offering; created: boolean } | 'not_found';

export type OfferingMediaRow = Pick<OfferingMedia, 'id' | 'kind'> & {
  category_id: string;
  file_path: string;
};
export type OfferingMediaAdd = OfferingMediaRow | 'not_found' | 'media_limit_reached';

/**
 * The Postgres version runs each call as the signed-in worker, so the row-level security policies
 * on offerings apply. Callers pass only the authenticated user's own id. Statistics are never written.
 */
export interface OfferingRepository {
  /** The worker's own offerings, active and paused, by category name. */
  list(workerId: string): Promise<Offering[]>;
  findOfferingId(workerId: string, categoryId: string): Promise<string | undefined>;
  listMedia(viewerId: string, workerId: string, activeOnly: boolean): Promise<OfferingMediaRow[]>;
  /** Reserves capacity before store is called. Store returns the uploaded object's path. */
  addMedia(workerId: string, offeringId: string, kind: OfferingMedia['kind'], store: () => Promise<string>): Promise<OfferingMediaAdd>;
  removeMedia(workerId: string, categoryId: string, mediaId: string): Promise<boolean>;
  /** Creates or replaces the offering. 'not_found' when the category is unknown or inactive. */
  save(workerId: string, categoryId: string, input: OfferingInput): Promise<OfferingSave>;
}

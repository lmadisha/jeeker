import type { BookingReview } from './bookings';
import type { OfferingMedia } from './jobs';

/** One category a worker offers, as any signed-in user sees it (GET /v1/workers/{id}/profile). */
export interface WorkerProfileOffering {
  category_id: string;
  category_name: string;
  /** Null until the worker sets a rate. */
  rate_cents: number | null;
  currency: string;
  jobs_completed: number;
  rating_avg: number | null;
  /** Recent published reviews of this worker in this category. */
  reviews: Pick<BookingReview, 'id' | 'stars' | 'comment'>[];
  media: OfferingMedia[];
}

/** The public fields of a worker. Nothing else about the person is ever in it. */
export interface WorkerProfile {
  id: string;
  first_name: string | null;
  photo_url: string | null;
  badges: { id_verified: boolean };
  /** True when no category has a completed job yet. */
  new_worker: boolean;
  /** Active categories only, most completed jobs first, then by category name. */
  offerings: WorkerProfileOffering[];
}

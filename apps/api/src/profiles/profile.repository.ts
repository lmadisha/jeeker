import type { WorkerProfileOffering } from '@jeeker/shared';

export type WorkerProfileRow = {
  id: string;
  first_name: string | null;
  photo_path: string | null;
  id_verified: boolean;
  offerings: Omit<WorkerProfileOffering, 'reviews' | 'media'>[];
};

/**
 * The Postgres version (profile.repository.postgres.ts) runs each call as the signed-in user, so
 * row-level security applies. Returns only public fields: never the surname, phone, date of birth,
 * base location, availability, cancellations or payout data.
 */
export interface ProfileRepository {
  /** An active worker with their active offerings (any order), or null for an unknown, non-worker or suspended user. */
  findWorker(viewerId: string, workerId: string): Promise<WorkerProfileRow | null>;
}

import type { WorkerProfileOffering } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { ProfileRepository, WorkerProfileRow } from './profile.repository';

type Offering = Omit<WorkerProfileOffering, 'recent_reviews' | 'media'> & Partial<Pick<WorkerProfileOffering, 'recent_reviews'>>;
type StoredOffering = Offering & { worker_id: string; is_active: boolean };

/** Fake for tests and local development without a database. Never imported by the production entry. */
export class InMemoryProfileRepository implements ProfileRepository {
  private readonly seededOfferings: StoredOffering[] = [];

  constructor(
    private readonly users: Pick<UserRepository, 'findById'>,
    private readonly offerings: readonly StoredOffering[] = [],
  ) {}

  seedOffering(workerId: string, offering: Offering, isActive = true) {
    this.seededOfferings.push({ ...offering, worker_id: workerId, is_active: isActive });
  }

  async findWorker(_viewerId: string, workerId: string): Promise<WorkerProfileRow | null> {
    const user = await this.users.findById(workerId);
    if (!user || user.suspended || !user.types.includes('worker')) return null;
    return {
      id: user.id,
      first_name: user.firstName ?? null,
      photo_path: user.photoPath ?? null,
      id_verified: user.idVerified,
      offerings: [...this.offerings, ...this.seededOfferings]
        .filter((o) => o.worker_id === workerId && o.is_active)
        .map(({ category_id, category_name, rate_cents, currency, jobs_completed, rating_avg, recent_reviews }) => ({
          category_id, category_name, rate_cents, currency, jobs_completed, rating_avg, recent_reviews: recent_reviews ?? [],
        })),
    };
  }
}

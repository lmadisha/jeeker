import type { WorkerProfileOffering } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { ProfileRepository, WorkerProfileRow } from './profile.repository';

type Offering = Omit<WorkerProfileOffering, 'reviews'>;

/** Fake for tests and local development without a database. Never imported by the production entry. */
export class InMemoryProfileRepository implements ProfileRepository {
  private readonly offerings: (Offering & { worker_id: string; is_active: boolean })[] = [];

  constructor(private readonly users: Pick<UserRepository, 'findById'>) {}

  seedOffering(workerId: string, offering: Offering, isActive = true) {
    this.offerings.push({ ...offering, worker_id: workerId, is_active: isActive });
  }

  async findWorker(_viewerId: string, workerId: string): Promise<WorkerProfileRow | null> {
    const user = await this.users.findById(workerId);
    if (!user || user.suspended || !user.types.includes('worker')) return null;
    return {
      id: user.id,
      first_name: user.firstName ?? null,
      photo_path: user.photoPath ?? null,
      id_verified: user.idVerified,
      offerings: this.offerings
        .filter((o) => o.worker_id === workerId && o.is_active)
        .map(({ category_id, category_name, rate_cents, currency, jobs_completed, rating_avg }) => ({
          category_id, category_name, rate_cents, currency, jobs_completed, rating_avg,
        })),
    };
  }
}

import type { WorkerProfileOffering } from '@jeeker/shared';

import type { ProfileRepository, WorkerProfileRow } from './profile.repository';

export type FoundProfile = Omit<WorkerProfileRow, 'offerings'> & {
  new_worker: boolean;
  offerings: Omit<WorkerProfileOffering, 'media'>[];
};

export class ProfileService {
  constructor(private readonly profiles?: ProfileRepository) {}

  /** False in production until the database is wired in. */
  get available() {
    return Boolean(this.profiles);
  }

  async worker(viewerId: string, workerId: string): Promise<FoundProfile | null> {
    const row = await this.profiles!.findWorker(viewerId, workerId);
    if (!row) return null;
    const offerings = row.offerings
      .map((offering): FoundProfile['offerings'][number] => ({ ...offering, reviews: [] }))
      .sort((a, b) => b.jobs_completed - a.jobs_completed || a.category_name.localeCompare(b.category_name));
    return { ...row, new_worker: !offerings.some((offering) => offering.jobs_completed > 0), offerings };
  }
}

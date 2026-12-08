import { randomUUID } from 'node:crypto';

import type { Category, Job } from '@jeeker/shared';

import type { JobRepository, NewJob } from './job.repository';

/** Fake for tests and local development without a database. Never imported by the production entry. */
export class InMemoryJobRepository implements JobRepository {
  /** Saved jobs with their owner, so tests can check what was stored. */
  readonly jobs: (Job & { client_id: string })[] = [];

  constructor(private readonly categories: (Category & { is_active?: boolean })[] = []) {}

  async listCategories() {
    return this.categories.filter((c) => c.is_active !== false).map(({ id, name, needs_review }) => ({ id, name, needs_review }));
  }

  async findCategory(_userId: string, id: string) {
    return (await this.listCategories()).find((c) => c.id === id) ?? null;
  }

  async create(clientId: string, job: NewJob) {
    const saved = { ...job, id: randomUUID(), created_at: new Date().toISOString(), client_id: clientId };
    this.jobs.push(saved);
    return { ...job, id: saved.id, created_at: saved.created_at };
  }
}

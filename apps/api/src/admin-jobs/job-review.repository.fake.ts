import { randomUUID } from 'node:crypto';

import type { JobDecisionRequest, JobReviewDetail, JobReviewItem } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { InMemoryJobRepository } from '../jobs/job.repository.fake';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import type { FakeAuditRow } from '../admin-audit/audit.repository.fake';
import type { AdminJobRepository, JobDecisionOutcome } from './job-review.repository';

export class InMemoryAdminJobRepository implements AdminJobRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(
    private readonly jobs: InMemoryJobRepository,
    private readonly users: Pick<UserRepository, 'findById'>,
    private readonly notifications: InMemoryNotificationRepository,
  ) {}

  async listInReview(actorId: string) {
    const held = this.jobs.jobs
      .filter((job) => job.status === 'in_review' && job.client_id !== actorId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    return Promise.all(held.map((job) => this.reviewItem(job)));
  }

  async find(_actorId: string, id: string): Promise<JobReviewDetail | null> {
    const job = this.jobs.jobs.find((candidate) => candidate.id === id);
    if (!job) return null;
    return { ...await this.reviewItem(job), status: job.status, hasLiveBooking: this.hasLiveBooking(id) };
  }

  private async reviewItem(job: InMemoryJobRepository['jobs'][number]): Promise<JobReviewItem> {
    const categories = await this.jobs.listCategories();
    return {
      id: job.id, title: job.title, description: job.description,
      categoryName: categories.find(({ id }) => id === job.category_id)?.name ?? '',
      startsAt: job.starts_at, priceCents: job.price_cents, currency: job.currency, area: job.area,
      clientFirstName: (await this.users.findById(job.client_id))?.firstName ?? null, createdAt: job.created_at,
    };
  }

  private hasLiveBooking(id: string) {
    return this.jobs.bookings.some((booking) => booking.job_id === id && booking.status !== 'cancelled' && booking.status !== 'refunded');
  }

  async ownerOf(_actorId: string, id: string) {
    return this.jobs.jobs.find((job) => job.id === id)?.client_id ?? null;
  }

  async decide(actorId: string, id: string, input: JobDecisionRequest): Promise<JobDecisionOutcome> {
    const job = this.jobs.jobs.find((candidate) => candidate.id === id);
    if (!job) return 'not_found';
    if (job.client_id === actorId) return 'forbidden';
    const release = input.decision === 'release';
    const outcome = release ? 'open' : 'cancelled';
    const action = `job.${input.decision}`;
    const expected = (!release && input.expectedStatus) || 'in_review';
    if (job.status !== expected) {
      return job.status === outcome && this.audit.some((entry) => entry.targetId === id && entry.actorId === actorId && entry.action === action)
        ? outcome : expected === 'open' ? 'job_not_open' : 'already_decided';
    }
    if (release && Date.parse(job.starts_at) <= Date.now()) return 'job_expired';
    if (expected === 'open' && this.hasLiveBooking(id)) return 'job_not_open';
    if (release) job.status = outcome;
    else this.jobs.cancel(job);
    this.audit.push({
      id: randomUUID(), createdAt: new Date().toISOString(),
      actorId, action, targetType: 'job', targetId: id, details: release ? {} : { reason: input.reason },
    });
    await this.notifications.add({
      userId: job.client_id, kind: release ? 'job_released' : 'job_removed', path: `/jobs/${id}`, params: { job_title: job.title },
    });
    return outcome;
  }
}

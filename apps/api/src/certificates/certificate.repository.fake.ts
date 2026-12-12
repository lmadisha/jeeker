import { randomUUID } from 'node:crypto';

import type { Certificate, JobRequirement } from '@jeeker/shared';

import type { OfferingRepository } from '../offerings/offering.repository';
import type { CertificateRepository, CertificateSubmission } from './certificate.repository';

type Requirement = { id: string; name: string; categoryId: string; isActive: boolean };

/** The status the worker sees, plus what the staff queue and the apply check need. Tests may seed a plain Certificate. */
export type StoredCertificate = Certificate & {
  id?: string; workerId?: string; requirementId?: string; path?: string; decidedBy?: string;
};

const statusOf = ({ status, submittedAt, rejectionReason }: Certificate): Certificate => ({ status, submittedAt, rejectionReason });

/** Local development and tests run with the same offering eligibility and reservation rules. */
export class InMemoryCertificateRepository implements CertificateRepository {
  private readonly submitting = new Set<string>();

  constructor(
    private readonly offerings: OfferingRepository,
    private readonly requirements: Requirement[],
    /** Keyed `workerId:requirementId`. */
    readonly certificates = new Map<string, StoredCertificate>(),
  ) {}

  async list(workerId: string) {
    const offerings = await this.offerings.list(workerId);
    const categories = new Map(offerings.map((offering) => [offering.category_id, offering.category_name]));
    return this.requirements.flatMap(({ id, name, isActive, categoryId }) => {
      const categoryName = categories.get(categoryId);
      if (!isActive || categoryName === undefined) return [];
      const stored = this.certificates.get(`${workerId}:${id}`);
      return [{ id, name, categoryName, certificate: stored ? statusOf(stored) : null }];
    }).sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  /** What the worker holds for each active requirement of a category. A rejected certificate counts as needed. */
  async requirementsFor(workerId: string, categoryId: string): Promise<JobRequirement[]> {
    return this.requirements.filter((row) => row.categoryId === categoryId && row.isActive)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map(({ id, name }) => {
        const status = this.certificates.get(`${workerId}:${id}`)?.status;
        return { id, name, status: status === 'approved' || status === 'pending' ? status : 'needed' };
      });
  }

  /** The requirement and category names the staff queue shows. */
  async describe(workerId: string, requirementId: string) {
    const requirement = this.requirements.find(({ id }) => id === requirementId);
    const offering = (await this.offerings.list(workerId)).find(({ category_id }) => category_id === requirement?.categoryId);
    return { requirementName: requirement?.name ?? '', categoryName: offering?.category_name ?? '' };
  }

  async submit(workerId: string, requirementId: string, path: string, store: () => Promise<void>): Promise<CertificateSubmission> {
    const requirement = this.requirements.find(({ id, isActive }) => id === requirementId && isActive);
    if (!requirement || !await this.offerings.findOfferingId(workerId, requirement.categoryId)) return 'not_found';
    const key = `${workerId}:${requirementId}`;
    const status = this.certificates.get(key)?.status;
    if (status === 'approved') return 'certificate_approved';
    if (status === 'pending' || this.submitting.has(key)) return 'certificate_pending';
    this.submitting.add(key);
    try {
      const certificate = { status: 'pending', submittedAt: new Date().toISOString(), rejectionReason: null } as const;
      await store();
      this.certificates.set(key, { ...certificate, id: randomUUID(), workerId, requirementId, path });
      return certificate;
    } finally {
      this.submitting.delete(key);
    }
  }
}

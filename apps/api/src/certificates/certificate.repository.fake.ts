import type { Certificate } from '@jeeker/shared';

import type { OfferingRepository } from '../offerings/offering.repository';
import type { CertificateRepository, CertificateSubmission } from './certificate.repository';

type Requirement = { id: string; name: string; categoryId: string; isActive: boolean };

/** Local development and tests run with the same offering eligibility and reservation rules. */
export class InMemoryCertificateRepository implements CertificateRepository {
  private readonly submitting = new Set<string>();

  constructor(
    private readonly offerings: OfferingRepository,
    private readonly requirements: Requirement[],
    private readonly certificates = new Map<string, Certificate>(),
  ) {}

  async list(workerId: string) {
    const offerings = await this.offerings.list(workerId);
    const categories = new Map(offerings.map((offering) => [offering.category_id, offering.category_name]));
    return this.requirements.flatMap(({ id, name, isActive, categoryId }) => {
      const categoryName = categories.get(categoryId);
      if (!isActive || categoryName === undefined) return [];
      return [{ id, name, categoryName, certificate: this.certificates.get(`${workerId}:${id}`) ?? null }];
    }).sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  async submit(workerId: string, requirementId: string, _path: string, store: () => Promise<void>): Promise<CertificateSubmission> {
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
      this.certificates.set(key, certificate);
      return certificate;
    } finally {
      this.submitting.delete(key);
    }
  }
}

import type { Certificate, CertificateRequirement } from '@jeeker/shared';

export type CertificateSubmission = Certificate | 'not_found' | 'certificate_pending' | 'certificate_approved';

export interface CertificateRepository {
  list(workerId: string): Promise<CertificateRequirement[]>;
  /** Reserve a pending row before calling private storage. Release the row if storage fails. */
  submit(workerId: string, requirementId: string, path: string, store: () => Promise<void>): Promise<CertificateSubmission>;
}

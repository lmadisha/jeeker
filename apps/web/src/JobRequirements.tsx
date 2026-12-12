'use client';

import { space, size, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { JobRequirement } from '@jeeker/shared';
import Link from 'next/link';

import { Body, c, text } from './signin/ui';

const t = en.browseJobs;
const label = { approved: t.requirementApproved, pending: t.requirementPending, needed: t.requirementNeeded };

/** W-04 and W-05: what the category needs and where the worker stands. Nothing renders when it needs nothing. */
export function JobRequirements({ requirements }: { requirements: JobRequirement[] }) {
  if (requirements.length === 0) return null;
  return (
    <section style={{ display: 'grid', gap: space[2] }}>
      <h2 style={{ ...text(type.title2), margin: 0 }}>{t.requirementsTitle}</h2>
      {requirements.map(({ id, name, status }) => (
        <Body key={id}>{t.requirementStatus.replace('{name}', () => name).replace('{status}', label[status])}</Body>
      ))}
      <Link href="/certificates" className="jk-btn" style={{
        ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{t.manageCertificates}</Link>
    </section>
  );
}

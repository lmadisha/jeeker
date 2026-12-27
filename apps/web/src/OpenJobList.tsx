import { size, space, type } from '@jeeker/design-tokens';
import { browseDistance, en, jobReasonText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type OpenJobCard, type RecommendedJobCard } from '@jeeker/shared';
import Link from 'next/link';
import type { CSSProperties } from 'react';

import { Body, c, text } from './signin/ui';

const t = en.browseJobs;

export function OpenJobList({ jobs }: { jobs: (OpenJobCard | RecommendedJobCard)[] }) {
  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      {jobs.map((job) => {
        const missing = 'reason' in job ? (job.requirements ?? []).filter(({ status }) => status !== 'approved') : [];
        return (
          <li key={job.id} style={{ borderBottom: `1px solid ${c('borderStrong')}` }}>
            <Link href={`/browse/${job.id}`} prefetch={false} className="jk-btn jk-btn-secondary" style={{
              display: 'grid', gap: space[1], minHeight: space[16], paddingBlock: space[3],
              textDecoration: 'none', color: c('text'), '--jk-secondary-hover': c('surface'),
            } as CSSProperties}>
              <h2 style={{ ...text(type.label), margin: 0 }}>{job.title}</h2>
              <Body>{job.category_name}</Body>
              <Body>{formatJobStart(job.starts_at)}</Body>
              <Body>{formatMoney(job.price_cents, job.currency)}</Body>
              <Body>{browseDistance(job.distance_m)}</Body>
              {'reason' in job && <Body>{jobReasonText(job.reason)}</Body>}
              {job.urgent && <Body>{t.urgent}</Body>}
              {missing.map(({ id, name, status }) => (
                <Body key={id}>{t.requirementStatus.replace('{status}', status === 'pending' ? t.requirementPending : t.requirementNeeded).replace('{name}', () => name)}</Body>
              ))}
            </Link>
            {missing.length > 0 && (
              <Link href="/certificates" className="jk-btn" style={{
                ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
              }}>{t.manageCertificates}</Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

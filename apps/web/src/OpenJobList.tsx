import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en, jobReasonText, jobRowDetails } from '@jeeker/i18n';
import { formatMoney, jobStartLabel, type OpenJobCard, type RecommendedJobCard } from '@jeeker/shared';
import Link from 'next/link';
import type { CSSProperties } from 'react';

import Icon from './Icon';
import { c, text } from './signin/ui';

const t = en.browseJobs;

const line: CSSProperties = { ...text(type.body), margin: 0, color: c('textSecondary') };
const heading: CSSProperties = { ...text(type.title3), fontFamily: fontFamily.displayWeb };

/** A job's title and price on one line: the head of a row and of Apply. */
export function JobHeading({ job }: { job: Pick<OpenJobCard, 'title' | 'price_cents' | 'currency'> }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space[4] }}>
      {/* The basis is six times the font size: with less room than that, the price goes to the next line. */}
      <h2 style={{ ...heading, margin: 0, flex: '1 1 6em', minWidth: 0 }}>{job.title}</h2>
      <span style={{ ...heading, fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        {formatMoney(job.price_cents, job.currency)}
      </span>
    </div>
  );
}

export function OpenJobList({ jobs }: { jobs: (OpenJobCard | RecommendedJobCard)[] }) {
  // The reason is one line at normal text size and wraps when text is enlarged, as on the phone.
  // Rows are drawn only in the browser, after the request, so the root size can be read here.
  const enlarged = typeof document !== 'undefined' && parseFloat(getComputedStyle(document.documentElement).fontSize) > 16;
  return (
    <ul style={{ listStyle: 'none', padding: 0, marginBlock: 0, marginInline: -size.screenMargin }}>
      {jobs.map((job) => {
        const missing = 'reason' in job ? (job.requirements ?? []).filter(({ status }) => status !== 'approved') : [];
        return (
          <li key={job.id} className="jk-job-row" style={{ borderBottom: `1px solid ${c('border')}` }}>
            <Link href={`/browse/${job.id}`} prefetch={false} className="jk-btn jk-btn-secondary" style={{
              display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'center', gap: space[1],
              minHeight: space[16], padding: `${space[4]}px ${space[5]}px`,
              textDecoration: 'none', color: c('text'), '--jk-secondary-hover': c('surface'),
            } as CSSProperties}>
              <JobHeading job={job} />
              <p style={line}>{jobRowDetails({
                start: jobStartLabel(job.starts_at), metres: job.distance_m, area: job.area, urgent: job.urgent,
              })}</p>
              {'reason' in job ? (
                <p style={{ ...line, display: 'flex', alignItems: 'flex-start', gap: space[3] / 2 }}>
                  {job.reason.source === 'ai' && (
                    <span style={{ display: 'flex', flexShrink: 0, color: c('link'), marginTop: (type.body.lineHeight - space[4]) / 2 }}>
                      <Icon name="spark" size={space[4]} />
                    </span>
                  )}
                  <span className={enlarged ? undefined : 'jk-job-reason'} style={{ minWidth: 0 }}>{jobReasonText(job.reason)}</span>
                </p>
              ) : <p style={line}>{job.category_name}</p>}
              {missing.map(({ id, name, status }) => (
                <p key={id} style={line}>{t.requirementStatus.replace('{status}', status === 'pending' ? t.requirementPending : t.requirementNeeded).replace('{name}', () => name)}</p>
              ))}
            </Link>
            {missing.length > 0 && (
              <Link href="/certificates" className="jk-btn" style={{
                ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin,
                marginInline: size.screenMargin, color: c('link'),
              }}>{t.manageCertificates}</Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

'use client';

import { ApiError, getJobApplicants } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatMoney, type JobApplicant } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.applicants;

export function ApplicantAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  const circle = {
    width: size.controlMd,
    height: size.controlMd,
    borderRadius: radius.full,
    flexShrink: 0,
  };
  if (photoUrl && !failed) {
    return (
      <img
        src={photoUrl}
        alt={t.photoLabel.replace('{name}', name)}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        style={{ ...circle, backgroundColor: c('surface'), objectFit: 'cover' }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        ...circle,
        ...text(type.title3),
        display: 'grid',
        placeItems: 'center',
        backgroundColor: c('selected'),
      }}
    >
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  );
}

export function ApplicantsView({
  id,
  result,
  onRetry,
}: {
  id: string;
  result: JobApplicant[] | string | undefined;
  onRetry?: () => void;
}) {
  return (
    <Screen>
      <Title>{t.title}</Title>
      {result === undefined && (
        <div role="status">
          <Body>{t.loading}</Body>
        </div>
      )}
      {typeof result === 'string' && (
        <>
          <ErrorText>{result === 'permission_denied' ? t.notAllowed : errorText(result)}</ErrorText>
          {onRetry && result !== 'permission_denied' && (
            <Button label={t.retry} onClick={onRetry} />
          )}
        </>
      )}
      {Array.isArray(result) &&
        (result.length === 0 ? (
          <section role="status">
            <h2 style={{ ...text(type.title3), margin: 0 }}>{t.empty}</h2>
            <Body>{t.emptyHint}</Body>
          </section>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[2] }}>
            {result.map(({ application_id, worker, offering, note, status }) => (
              <li
                key={application_id}
                style={{
                  display: 'grid',
                  gap: space[1],
                  padding: space[3],
                  minWidth: 0,
                  border: `1px solid ${c('borderStrong')}`,
                  borderRadius: radius.md,
                  overflowWrap: 'anywhere',
                }}
              >
                <Link
                  href={`/workers/${worker.id}`}
                  aria-label={en.workerProfile.viewProfile.replace(
                    '{name}',
                    worker.first_name ?? t.fallbackName,
                  )}
                  style={{ display: 'flex', alignItems: 'center', gap: space[2], color: 'inherit' }}
                >
                  <ApplicantAvatar
                    key={worker.photo_url}
                    photoUrl={worker.photo_url}
                    name={worker.first_name ?? t.fallbackName}
                  />
                  <h2 style={{ ...text(type.title3), margin: 0 }}>
                    {worker.first_name ?? t.fallbackName}
                  </h2>
                </Link>
                {worker.id_verified && <Body>{t.idVerified}</Body>}
                {offering.rate_cents !== null && (
                  <Body>
                    {t.rate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}
                  </Body>
                )}
                <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
                <Body>
                  {offering.rating_avg === null
                    ? t.noRatings
                    : t.rating.replace('{rating}', String(offering.rating_avg))}
                </Body>
                {note && <Body>{note}</Body>}
                <Body>{t.statuses[status]}</Body>
                <Link href={`/chats/${application_id}`} className="jk-btn" style={{
                  ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
                }}>{en.chat.message}</Link>
                {status === 'pending' && (
                  <Link
                    href={`/jobs/${id}/applicants/${application_id}/hire`}
                    className="jk-btn"
                    style={{
                      ...text(type.button),
                      display: 'grid',
                      placeItems: 'center',
                      justifySelf: 'start',
                      minHeight: size.touchMin,
                      minWidth: size.touchMin,
                      paddingInline: space[3],
                      color: c('link'),
                    }}
                  >
                    {en.confirmHire.hire}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        ))}
      <Link
        href={`/jobs/${id}`}
        className="jk-btn"
        style={{
          ...text(type.button),
          display: 'grid',
          placeItems: 'center',
          minHeight: size.touchMin,
          color: c('link'),
        }}
      >
        {t.back}
      </Link>
    </Screen>
  );
}

export default function ApplicantsPage() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <Applicants key={`${id}:${token}`} id={id} token={token} />;
}

function Applicants({ id, token }: { id: string; token: string | null | undefined }) {
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    getJobApplicants({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (applicants) => {
        if (active) setResult(applicants);
      },
      (error: unknown) => {
        if (active) setResult(error instanceof ApiError ? error.code : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [id, token, attempt]);

  return (
    <ApplicantsView
      id={id}
      result={token === null ? 'unauthenticated' : result}
      onRetry={
        token
          ? () => {
              setResult(undefined);
              setAttempt((previous) => previous + 1);
            }
          : undefined
      }
    />
  );
}

'use client';

import { ApiError, getJobApplicants, setShortlisted } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatMoney, type JobApplicant } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.applicants;
const s = en.shortlist;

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
  shortlist = false,
  onShortlist,
  saving,
  saveError,
}: {
  id: string;
  result: JobApplicant[] | string | undefined;
  onRetry?: () => void;
  shortlist?: boolean;
  onShortlist?: (id: string, shortlisted: boolean) => void;
  saving?: string;
  saveError?: { id: string; code: string };
}) {
  const selected = Array.isArray(result)
    ? result.filter((applicant) => applicant.status === 'pending' && applicant.shortlisted)
    : [];
  const cards = Array.isArray(result) ? (shortlist ? selected : result) : undefined;
  const shortlistLabel = s.count.replace('{count}', String(selected.length));
  const shortlistStyle = { ...text(type.button), display: 'grid', placeItems: 'center', minHeight: size.touchMin };
  return (
    <Screen>
      <Title>{shortlist ? s.title : t.title}</Title>
      {!shortlist && cards && (saving !== undefined ? (
        <span role="link" aria-disabled="true" className="jk-btn" style={{ ...shortlistStyle, color: c('textTertiary') }}>
          {shortlistLabel}
        </span>
      ) : (
        <Link
          href={`/jobs/${id}/shortlist`}
          className="jk-btn"
          style={{ ...shortlistStyle, color: c('link') }}
        >
          {shortlistLabel}
        </Link>
      ))}
      {result === undefined && (
        <div role="status">
          <Body>{shortlist ? s.loading : t.loading}</Body>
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
      {cards &&
        (cards.length === 0 ? (
          <section role="status">
            <h2 style={{ ...text(type.title3), margin: 0 }}>{shortlist ? s.empty : t.empty}</h2>
            <Body>{shortlist ? s.emptyHint : t.emptyHint}</Body>
          </section>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[2] }}>
            {cards.map(({ application_id, worker, offering, note, status, shortlisted }) => (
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
                {status === 'pending' && onShortlist && (
                  <Button
                    quiet
                    label={saving === application_id ? s.saving : shortlist ? s.remove : shortlisted ? s.onShortlist : s.add}
                    disabled={saving !== undefined}
                    onClick={() => onShortlist(application_id, !shortlisted)}
                  />
                )}
                {saveError?.id === application_id && (
                  <ErrorText>{saveError.code === 'not_found' ? s.missing : errorText(saveError.code)}</ErrorText>
                )}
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
        href={shortlist ? `/jobs/${id}/applicants` : `/jobs/${id}`}
        className="jk-btn"
        style={{
          ...text(type.button),
          display: 'grid',
          placeItems: 'center',
          minHeight: size.touchMin,
          color: c('link'),
        }}
      >
        {shortlist ? s.back : t.back}
      </Link>
    </Screen>
  );
}

export default function ApplicantsPage() {
  return <ApplicantScreen />;
}

export function ApplicantScreen({ shortlist = false }: { shortlist?: boolean }) {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <Applicants key={`${id}:${token}:${shortlist}`} id={id} token={token} shortlist={shortlist} />;
}

function Applicants({ id, token, shortlist }: { id: string; token: string | null | undefined; shortlist: boolean }) {
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<string>();
  const [saveError, setSaveError] = useState<{ id: string; code: string }>();
  const pending = useRef<Promise<void> | undefined>(undefined);

  function updateShortlist(applicationId: string, shortlisted: boolean) {
    if (!token || pending.current) return;
    setSaving(applicationId);
    setSaveError(undefined);
    pending.current = setShortlisted({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId, shortlisted)
      .then((application) => {
        setResult((previous) => Array.isArray(previous)
          ? previous.map((card) => card.application_id === application.id
            ? { ...card, shortlisted: application.shortlisted }
            : card)
          : previous);
      }, (error: unknown) => {
        setSaveError({ id: applicationId, code: error instanceof ApiError ? error.code : 'unknown' });
      }).finally(() => {
        pending.current = undefined;
        setSaving(undefined);
      });
  }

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
      shortlist={shortlist}
      onShortlist={updateShortlist}
      saving={saving}
      saveError={saveError}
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

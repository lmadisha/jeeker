'use client';

import { ApiError, getWorkerProfile } from '@jeeker/api-client';
import { space, type } from '@jeeker/design-tokens';
import { en, reviewStars } from '@jeeker/i18n';
import { formatMoney, type WorkerProfile } from '@jeeker/shared';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { ApplicantAvatar } from './Applicants';
import { apiBaseUrl } from './config';
import { OfferingMediaGrid } from './OfferingMedia';
import { ReportLink } from './ReportOrBlock';
import { useSession } from './session';
import { Body, Button, Screen, text, Title } from './signin/ui';

const t = en.workerProfile;

export type ProfileResult = WorkerProfile | string | ApiError | undefined;

/** Loads one worker's public profile. Shared by S-10 and W-09. */
export function useWorkerProfile(id: string | undefined, token: string | null | undefined) {
  const [result, setResult] = useState<WorkerProfile | string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token || !id) return;
    let active = true;
    getWorkerProfile({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (profile) => {
        if (active) setResult(profile);
      },
      (error: unknown) => {
        if (active) setResult(error instanceof ApiError ? error : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [id, token, attempt]);
  const retry = () => {
    setResult(undefined);
    setAttempt((previous) => previous + 1);
  };
  return { result: token === null ? 'unauthenticated' : result, retry };
}

export function ProfileBody({ result, onRetry, onBack }: { result: ProfileResult; onRetry?: () => void; onBack?: () => void }) {
  if (result === undefined) {
    return (
      <LoadingState label={t.loading} />
    );
  }
  if (typeof result === 'string' || result instanceof ApiError) {
    const code = result instanceof ApiError ? result.code : result;
    return <RequestState error={result}
      fallback={code === 'not_found' ? t.notFound : code === 'permission_denied' ? t.notAllowed : undefined}
      retry={code !== 'not_found' && code !== 'permission_denied' ? onRetry : undefined} />;
  }
  const name = result.first_name ?? t.fallbackName;
  const back = onBack && <Button quiet label={t.back} onClick={onBack} />;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
        <ApplicantAvatar key={result.photo_url} photoUrl={result.photo_url} name={name} />
        <h1 style={{ ...text(type.title2), margin: 0 }}>{name}</h1>
      </div>
      {result.badges.id_verified && <Body>{t.idVerified}</Body>}
      {result.new_worker && (
        <section>
          <h2 style={{ ...text(type.title3), margin: 0 }}>{t.newTitle}</h2>
          <Body>{t.newHint.replace('{name}', name)}</Body>
        </section>
      )}
      {result.offerings.length === 0 && <EmptyState message={t.noCategories} action={back} />}
      {result.offerings.map((offering) => (
        <section key={offering.category_id} style={{ display: 'grid', gap: space[1] }}>
          <h2 style={{ ...text(type.title3), margin: 0 }}>{offering.category_name}</h2>
          <Body>
            {offering.rate_cents === null
              ? t.noRate
              : t.rate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}
          </Body>
          {!result.new_worker && (
            <>
              <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
              <Body>
                {offering.rating_avg === null
                  ? t.newLabel
                  : t.rating.replace('{rating}', offering.rating_avg.toFixed(1))}
              </Body>
            </>
          )}
          <OfferingMediaGrid items={offering.media} />
          {offering.recent_reviews.length === 0 ? <EmptyState message={t.noReviews} action={back} /> : offering.recent_reviews.map((review) => (
            <div key={review.created_at}>
              <Body>{reviewStars(review.stars)}</Body>
              {review.comment && <Body>{review.comment}</Body>}
              {review.author_first_name && <Body>{t.reviewBy.replace('{name}', review.author_first_name)}</Body>}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

/** S-10: any signed-in user, public fields only. */
export default function WorkerProfilePage() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <WorkerProfileScreen key={`${id}:${token}`} id={id} token={token} />;
}

function WorkerProfileScreen({ id, token }: { id: string; token: string | null | undefined }) {
  const { result, retry } = useWorkerProfile(id, token);
  return (
    <Screen>
      <Title>{t.title}</Title>
      <ProfileBody result={result} onRetry={token ? retry : undefined} onBack={() => history.back()} />
      {token && typeof result === 'object' && !(result instanceof ApiError) && <ReportLink targetType="user" targetId={result.id} />}
      <Button quiet label={t.back} onClick={() => history.back()} />
    </Screen>
  );
}

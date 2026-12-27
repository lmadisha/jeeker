'use client';

import { ApiError, getRecommendedJobs } from '@jeeker/api-client';
import { size, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { canVerifyId, type RecommendedJobCard } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import MainTitle from './MainTitle';
import { useMe } from './me';
import { NotificationBell } from './Notifications';
import { OpenJobList } from './OpenJobList';
import { useSession } from './session';
import { c, ErrorText, Screen, text } from './signin/ui';

type State =
  | { kind: 'loading' | 'signedOut' }
  | { kind: 'error'; code: string; failure?: ApiError }
  | { kind: 'ready'; jobs: RecommendedJobCard[] };

const t = en.forYou;
const actionStyle = {
  ...text(type.button),
  display: 'grid',
  placeItems: 'center',
  minHeight: size.touchMin,
  color: c('link'),
};

export function ForYouView({ state, verify, onRetry }: { state: State; verify?: boolean; onRetry(): void }) {
  return (
    <Screen>
      <MainTitle action={<NotificationBell />}>{t.title}</MainTitle>
      {verify && <PageLink href="/verify-id">{en.verifyId.title}</PageLink>}
      {state.kind === 'loading' && <LoadingState label={en.browseJobs.loading} />}
      {state.kind === 'signedOut' && <ErrorText>{errorText('unauthenticated')}</ErrorText>}
      {state.kind === 'error' && <RequestState error={state.failure ?? state.code} retry={onRetry} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />}
      {state.kind === 'ready' && (state.jobs.length ? <OpenJobList jobs={state.jobs} /> : (
        <EmptyState message={t.empty} action={<>
          <Link href="/offerings/add" className="jk-btn" style={actionStyle}>{t.addCategory}</Link>
          <Link href="/browse" className="jk-btn" style={actionStyle}>{en.browseJobs.title}</Link>
        </>} />
      ))}
    </Screen>
  );
}

export default function ForYou() {
  const { token } = useSession();
  return <Recommendations key={token} token={token} />;
}

function Recommendations({ token }: { token: string | null | undefined }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { me } = useMe();

  useEffect(() => {
    if (!token) return;
    let active = true;
    getRecommendedJobs({ baseUrl: apiBaseUrl, getToken: () => token }, 'card').then(
      (jobs) => { if (active) setState({ kind: 'ready', jobs }); },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown', failure: error instanceof ApiError ? error : undefined });
      },
    );
    return () => { active = false; };
  }, [token, attempt]);

  return <ForYouView verify={canVerifyId(me)} state={token === null ? { kind: 'signedOut' } : state} onRetry={() => {
    setState({ kind: 'loading' });
    setAttempt((count) => count + 1);
  }} />;
}

'use client';

import { ApiError, getRecommendedJobs } from '@jeeker/api-client';
import { size, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import type { RecommendedJob } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from './config';
import { OpenJobList } from './OpenJobList';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

type State =
  | { kind: 'loading' | 'signedOut' }
  | { kind: 'error'; code: string }
  | { kind: 'ready'; jobs: RecommendedJob[] };

const t = en.forYou;
const actionStyle = {
  ...text(type.button),
  display: 'grid',
  placeItems: 'center',
  minHeight: size.touchMin,
  color: c('link'),
};

export function ForYouView({ state, onRetry }: { state: State; onRetry(): void }) {
  return (
    <Screen>
      <Title>{t.title}</Title>
      {state.kind === 'loading' && <div role="status"><Body>{en.browseJobs.loading}</Body></div>}
      {state.kind === 'signedOut' && <ErrorText>{errorText('unauthenticated')}</ErrorText>}
      {state.kind === 'error' && (
        <>
          <ErrorText>{errorText(state.code)}</ErrorText>
          <Button quiet label={en.postJob.retry} onClick={onRetry} />
        </>
      )}
      {state.kind === 'ready' && (state.jobs.length ? <OpenJobList jobs={state.jobs} /> : (
        <>
          <div role="status"><Body>{t.empty}</Body></div>
          <Link href="/offerings/add" className="jk-btn" style={actionStyle}>{t.addCategory}</Link>
          <Link href="/browse" className="jk-btn" style={actionStyle}>{en.browseJobs.title}</Link>
        </>
      ))}
      <Link href="/" className="jk-btn" style={actionStyle}>{en.myJobs.home}</Link>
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

  useEffect(() => {
    if (!token) return;
    let active = true;
    getRecommendedJobs({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (jobs) => { if (active) setState({ kind: 'ready', jobs }); },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown' });
      },
    );
    return () => { active = false; };
  }, [token, attempt]);

  return <ForYouView state={token === null ? { kind: 'signedOut' } : state} onRetry={() => {
    setState({ kind: 'loading' });
    setAttempt((count) => count + 1);
  }} />;
}

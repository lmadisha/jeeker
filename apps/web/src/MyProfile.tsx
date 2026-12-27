'use client';

import { ApiError } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { canVerifyId, firstScreen, type MeResponse, type WorkerProfile } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, RequestState } from './components/ScreenState';
import Icon from './Icon';
import MainTitle, { iconLinkStyle } from './MainTitle';
import { useMe } from './me';
import { useSession } from './session';
import { Body, c, Screen, text } from './signin/ui';
import { ProfileBody, useWorkerProfile, type ProfileResult } from './WorkerProfile';

const t = en.myProfile;

/** What is missing from the profile, each with the screen that fixes it. */
export function profilePrompts({ photo_url, offerings }: WorkerProfile) {
  const prompts: { text: string; href: string }[] = [];
  if (!photo_url) prompts.push({ text: t.addPhoto, href: '/basic-details' });
  if (offerings.length === 0) prompts.push({ text: t.addCategory, href: '/offerings/add' });
  for (const offering of offerings) {
    if (offering.rate_cents === null) {
      prompts.push({
        text: t.setRate.replace('{category}', offering.category_name),
        href: `/offerings/${offering.category_id}`,
      });
    }
  }
  return prompts;
}

/** The pages that are reached from Profile. */
function Rows({ me }: { me: MeResponse }) {
  const { side } = useMe();
  const worker = me.types.includes('worker');
  const client = me.types.includes('client');
  const other = side === 'client' ? 'worker' : 'client';
  const rows: [href: string, label: string][] = [];
  if (canVerifyId(me)) rows.push(['/verify-id', en.verifyId.title]);
  if (worker) rows.push(
    ['/applications', en.myApplications.title], ['/offerings', en.offerings.title],
    ['/earnings', en.earnings.title], ['/payout-account', en.payoutAccount.title],
  );
  if (client && worker) rows.push(['/payments', en.payments.title]);
  rows.push(['/help', en.help.title]);
  if (client && worker) rows.push([firstScreen(other), other === 'client' ? en.nav.toClient : en.nav.toWorker]);
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map(([href, label], index) => (
        <li key={href} style={{ borderTop: index ? `1px solid ${c('border')}` : undefined }}>
          <Link href={href} className="jk-btn" style={{
            ...text(type.bodyLg), display: 'flex', alignItems: 'center', minHeight: size.touchMin,
            paddingBlock: space[2], color: c('text'), textDecoration: 'none',
          }}>{label}</Link>
        </li>
      ))}
    </ul>
  );
}

/** W-09: the rows to everything else and, for a worker, their public profile and what to fix. */
export function MyProfileView({ me, error, result, onRetry }: {
  me?: MeResponse; error?: string | ApiError; result?: ProfileResult; onRetry?: () => void;
}) {
  const profile = typeof result === 'object' && !(result instanceof ApiError) ? result : undefined;
  const worker = me?.types.includes('worker');
  return (
    <Screen>
      <MainTitle action={
        <Link href="/settings" className="jk-btn" aria-label={en.settings.title} style={iconLinkStyle}>
          <Icon name="settings" />
        </Link>
      }>{t.title}</MainTitle>
      {!me ? (error ? <RequestState error={error} retry={onRetry} /> : <LoadingState label={en.workerProfile.loading} />) : <>
        {/* A worker's public profile, below the rows, starts with the name. */}
        {!worker && me.first_name && <h2 style={{ ...text(type.title2), margin: 0 }}>{me.first_name}</h2>}
        <Rows me={me} />
        {worker && <>
          <Body>{t.note}</Body>
          <ProfileBody result={result} onRetry={onRetry} />
        </>}
        {profile && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[1] }}>
            {profilePrompts(profile).map((prompt) => (
              <li key={prompt.href} style={{ display: 'grid' }}>
                <PageLink href={prompt.href}>{prompt.text}</PageLink>
              </li>
            ))}
          </ul>
        )}
        <PageLink href="/basic-details">{t.editDetails}</PageLink>
      </>}
    </Screen>
  );
}

export default function MyProfilePage() {
  const { token } = useSession();
  const { reload } = useMe();
  // Always the account as it is now, never the stored copy.
  const [account, setAccount] = useState<MeResponse | ApiError | 'unknown'>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let active = true;
    reload().then(
      (me) => { if (active) setAccount(me); },
      (error: unknown) => { if (active) setAccount(error instanceof ApiError ? error : 'unknown'); },
    );
    return () => { active = false; };
  }, [token, attempt, reload]);
  const me = typeof account === 'object' && !(account instanceof ApiError) ? account : undefined;
  const { result, retry } = useWorkerProfile(me?.types.includes('worker') ? me.id : undefined, token);
  const retryAccount = () => {
    setAccount(undefined);
    setAttempt((previous) => previous + 1);
  };
  return (
    <MyProfileView
      me={token ? me : undefined}
      error={token === null ? 'unauthenticated' : typeof account === 'string' || account instanceof ApiError ? account : undefined}
      result={result}
      onRetry={token ? (me ? retry : retryAccount) : undefined}
    />
  );
}

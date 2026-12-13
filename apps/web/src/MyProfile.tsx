'use client';

import { ApiError, getMe } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { WorkerProfile } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import { NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, c, Screen, text, Title } from './signin/ui';
import { ProfileBody, useWorkerProfile, type ProfileResult } from './WorkerProfile';

const t = en.myProfile;

function LinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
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
      {children}
    </Link>
  );
}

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

/** W-09: the worker's own public profile, what clients see, and what to fix. */
export function MyProfileView({ result, onRetry }: { result: ProfileResult; onRetry?: () => void }) {
  const profile = typeof result === 'object' && !(result instanceof ApiError) ? result : undefined;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{t.note}</Body>
      <ProfileBody result={result} onRetry={onRetry} />
      {profile && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[1] }}>
          {profilePrompts(profile).map((prompt) => (
            <li key={prompt.href}>
              <LinkButton href={prompt.href}>{prompt.text}</LinkButton>
            </li>
          ))}
        </ul>
      )}
      <LinkButton href="/basic-details">{t.editDetails}</LinkButton>
      <LinkButton href="/offerings">{t.manageCategories}</LinkButton>
      <LinkButton href="/payout-account">{en.payoutAccount.title}</LinkButton>
    </Screen>
  );
}

export default function MyProfilePage() {
  const { token } = useSession();
  const [me, setMe] = useState<{ id: string; worker: boolean } | string>();
  const [meAttempt, setMeAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    getMe({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      ({ id, types }) => setMe({ id, worker: types.includes('worker') }),
      () => setMe('unknown'),
    );
  }, [token, meAttempt]);
  const id = typeof me === 'object' && me.worker ? me.id : undefined;
  const { result, retry } = useWorkerProfile(id, token);
  const retryMe = () => {
    setMe(undefined);
    setMeAttempt((previous) => previous + 1);
  };
  if (typeof me === 'object' && !me.worker) {
    return (
      <Screen>
        <Title>{t.title}</Title>
        <NotAllowedState message={t.notWorker} href="/choose-role" label={en.screenState.chooseRole} />
      </Screen>
    );
  }
  return (
    <MyProfileView
      result={token === null ? 'unauthenticated' : typeof me === 'string' ? me : result}
      onRetry={token ? (typeof me === 'string' ? retryMe : retry) : undefined}
    />
  );
}

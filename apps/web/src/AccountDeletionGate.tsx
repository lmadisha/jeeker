'use client';

import type { AccountDeletionState } from '@jeeker/api-client';
import { fontFamily, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { LoadingState } from './components/ScreenState';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, text } from './signin/ui';

const t = en.settings.deletion;

export default function AccountDeletionGate({ children }: { children: ReactNode }) {
  const { deletionState } = useSession();
  return deletionState ? <DeletionStatus state={deletionState} /> : children;
}

function DeletionStatus({ state: deletionState }: { state: AccountDeletionState }) {
  const { retryDeletion, dismissDeletion } = useSession();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { heading.current?.focus(); }, []);

  const busy = deletionState === 'running';
  const ended = deletionState === 'complete' || deletionState === 'expired';
  const blocked = deletionState === 'blocked';
  const canReturn = blocked || deletionState === 'denied' || deletionState === 'invalid'
    || deletionState === 'unavailable' || deletionState === 'storage';
  const canRetry = !busy && !ended && deletionState !== 'denied' && deletionState !== 'invalid' && !blocked;

  async function leave(href: '/bookings' | '/settings' | '/') {
    setFailed(false);
    if (await dismissDeletion()) router.replace(href);
    else setFailed(true);
  }

  return (
    <Screen>
      <h1 ref={heading} tabIndex={-1} style={{ ...text(type.title1), fontFamily: fontFamily.displayWeb, margin: 0 }}>
        {t.statusTitle}
      </h1>
      {busy ? <LoadingState label={t.states.running} rows={1} /> :
        <div role="status"><Body>{t.states[deletionState]}</Body></div>}
      {failed && <ErrorText>{t.restoreFailed}</ErrorText>}
      {canRetry && <Button label={t.retry} onClick={() => { setFailed(false); void retryDeletion(); }} />}
      {blocked && <Button label={t.bookings} onClick={() => void leave('/bookings')} />}
      {canReturn && <Button quiet label={en.settings.back} onClick={() => void leave('/settings')} />}
      {ended && <Button label={t.continue} onClick={() => void leave('/')} />}
    </Screen>
  );
}

import { en } from '@jeeker/i18n';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { LoadingState } from './components/ScreenState';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title } from './signin/ui';

const t = en.settings.deletion;

export default function AccountDeletionGate({ children }: { children: ReactNode }) {
  const { deletionState, retryDeletion, dismissDeletion } = useSession();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  if (!deletionState) return children;

  const busy = deletionState === 'running';
  const ended = deletionState === 'complete' || deletionState === 'expired';
  const blocked = deletionState === 'blocked';
  const canReturn = blocked || deletionState === 'denied' || deletionState === 'invalid'
    || deletionState === 'unavailable' || deletionState === 'storage';
  const canRetry = !busy && !ended && deletionState !== 'denied' && deletionState !== 'invalid' && !blocked;

  async function leave(href: '/bookings' | '/settings' | '/') {
    setFailed(false);
    if (!(await dismissDeletion())) return setFailed(true);
    // This screen took the place of the tabs, which start again on a page of either side. So open a known one.
    if (router.canDismiss()) router.dismissAll();
    router.replace(href === '/settings' ? '/profile' : href);
    if (href === '/settings') router.push(href);
  }

  return (
    <Screen scroll>
      <Title>{t.statusTitle}</Title>
      {busy ? <LoadingState label={t.states.running} rows={1} /> : <Body live>{t.states[deletionState]}</Body>}
      {failed && <ErrorText>{t.restoreFailed}</ErrorText>}
      {canRetry && <Button label={t.retry} onPress={() => { setFailed(false); void retryDeletion(); }} />}
      {blocked && <Button label={t.bookings} onPress={() => void leave('/bookings')} />}
      {canReturn && <Button quiet label={en.settings.back} onPress={() => void leave('/settings')} />}
      {ended && <Button label={t.continue} onPress={() => void leave('/')} />}
    </Screen>
  );
}

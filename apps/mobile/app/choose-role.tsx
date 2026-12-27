import { ApiError } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { accountStep, type MeResponse } from '@jeeker/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { Back, useBack } from '../src/components/Back';
import { LoadingState, NotAllowedState, RequestState } from '../src/components/ScreenState';
import { apiBaseUrl } from '../src/config';
import { useMe } from '../src/me';
import RoleChoice from '../src/RoleChoice';
import { useSession } from '../src/session';
import { Screen } from '../src/signin/ui';

export default function ChooseRole() {
  const router = useRouter();
  const back = useBack();
  const { token } = useSession();
  const { reload } = useMe();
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

  // Saving over roles that were never loaded would drop them.
  if (!token || !account || account === 'unknown' || account instanceof ApiError) {
    return (
      <Screen>
        {token === null ? <NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} />
          : account === 'unknown' || account instanceof ApiError ? <>
            <RequestState error={account} retry={() => { setAccount(undefined); setAttempt((n) => n + 1); }} />
            <Back />
          </> : <LoadingState label={en.push.loading} />}
      </Screen>
    );
  }
  // Decided by the account as it was when the form opened.
  const complete = !accountStep(account);
  // The menu follows the new roles.
  const saved = () => { void reload().catch(() => {}); back(); };
  return (
    <RoleChoice
      client={{ baseUrl: apiBaseUrl, getToken: () => token }}
      initialTypes={account.types}
      onDone={complete ? saved : () => router.replace('/')}
      onBack={complete ? back : undefined}
      backLabel={en.push.back}
    />
  );
}

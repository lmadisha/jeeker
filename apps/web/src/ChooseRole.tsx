'use client';

import { ApiError } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { accountStep, type MeResponse } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useMe } from './me';
import RoleChoice from './RoleChoice';
import { useSession } from './session';
import { Screen } from './signin/ui';

export default function ChooseRole() {
  const router = useRouter();
  const { token } = useSession();
  const { reload } = useMe();
  const [account, setAccount] = useState<MeResponse | ApiError | 'unknown'>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (token === undefined) return;
    let active = true;
    reload().then(
      (me) => { if (active) setAccount(me); },
      (error: unknown) => { if (active) setAccount(error instanceof ApiError ? error : 'unknown'); },
    );
    return () => { active = false; };
  }, [token, attempt, reload]);

  // Saving over roles that were never loaded would drop them.
  if (!account || account === 'unknown' || account instanceof ApiError) {
    return (
      <Screen>
        {account
          ? <RequestState error={account} retry={() => { setAccount(undefined); setAttempt((n) => n + 1); }} />
          : <LoadingState label={en.push.loading} />}
      </Screen>
    );
  }
  // Decided by the account as it was when the form opened.
  const complete = !accountStep(account);
  return (
    <RoleChoice
      client={{ baseUrl: apiBaseUrl, getToken: () => token ?? null }}
      initialTypes={account.types}
      onDone={() => router.replace(complete ? '/profile' : '/')}
      onBack={complete ? () => router.replace('/profile') : undefined}
      backLabel={en.push.back}
    />
  );
}

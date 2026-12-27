import { en } from '@jeeker/i18n';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import BasicDetails from '../src/BasicDetails';
import { useBack } from '../src/components/Back';
import { apiBaseUrl } from '../src/config';
import { useCompleteAccount, useMe } from '../src/me';
import { useSession } from '../src/session';

export default function BasicDetailsRoute() {
  const router = useRouter();
  const back = useBack();
  const complete = useCompleteAccount();
  const { me, reload } = useMe();
  const { token } = useSession();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  // From an account that was complete it returns there; during sign-up `/` picks the next step.
  return <BasicDetails client={client} me={me} onBack={complete ? back : undefined} backLabel={en.push.back}
    onDone={() => {
      if (!complete) return router.replace('/');
      reload().catch(() => {});
      back();
    }} />;
}

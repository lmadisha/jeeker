import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import BasicDetails from '../src/BasicDetails';
import { apiBaseUrl } from '../src/config';
import { useSession } from '../src/session';

export default function BasicDetailsRoute() {
  const router = useRouter();
  const { token } = useSession();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  return <BasicDetails client={client} onDone={() => router.replace('/')} />;
}

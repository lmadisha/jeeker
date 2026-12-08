import { useRouter } from 'expo-router';

import BasicDetails from '../src/BasicDetails';
import { apiBaseUrl } from '../src/config';
import { useSession } from '../src/session';

export default function BasicDetailsRoute() {
  const router = useRouter();
  const { token } = useSession();
  return <BasicDetails client={{ baseUrl: apiBaseUrl, getToken: () => token ?? null }} onDone={() => router.replace('/')} />;
}

import { useRouter } from 'expo-router';

import { apiBaseUrl } from '../src/config';
import RoleChoice from '../src/RoleChoice';
import { useSession } from '../src/session';

export default function ChooseRole() {
  const router = useRouter();
  const { token } = useSession();
  return (
    <RoleChoice
      client={{ baseUrl: apiBaseUrl, getToken: () => token ?? null }}
      onDone={() => router.replace('/')}
    />
  );
}

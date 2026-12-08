'use client';

import { useRouter } from 'next/navigation';

import RoleChoice from './RoleChoice';
import { apiBaseUrl } from './config';
import { useSession } from './session';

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

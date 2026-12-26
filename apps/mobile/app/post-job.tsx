import { useRouter } from 'expo-router';

import { apiBaseUrl } from '../src/config';
import PostJob from '../src/PostJob';
import { useSession } from '../src/session';

export default function PostJobRoute() {
  const router = useRouter();
  const { token } = useSession();
  // The form loads categories on mount, so wait until the stored token has been read.
  if (token === undefined) return null;
  return <PostJob client={{ baseUrl: apiBaseUrl, getToken: () => token ?? null }} onDone={() => router.replace('/')} onMyJobs={() => router.dismissTo('/jobs')} />;
}

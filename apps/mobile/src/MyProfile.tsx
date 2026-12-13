import { ApiError, getMe } from '@jeeker/api-client';
import { space } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { WorkerProfile } from '@jeeker/shared';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import { NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, Screen, Title } from './signin/ui';
import { ProfileBody, useWorkerProfile } from './WorkerProfile';

const t = en.myProfile;

/** What is missing from the profile, each with the screen that fixes it. */
function profilePrompts({ photo_url, offerings }: WorkerProfile) {
  const prompts: { text: string; href: string }[] = [];
  if (!photo_url) prompts.push({ text: t.addPhoto, href: '/basic-details' });
  if (offerings.length === 0) prompts.push({ text: t.addCategory, href: '/offerings/add' });
  for (const offering of offerings) {
    if (offering.rate_cents === null) {
      prompts.push({
        text: t.setRate.replace('{category}', offering.category_name),
        href: `/offerings/${offering.category_id}`,
      });
    }
  }
  return prompts;
}

/** W-09: the worker's own public profile, what clients see, and what to fix. */
export default function MyProfilePage() {
  const { token } = useSession();
  const router = useRouter();
  const [me, setMe] = useState<{ id: string; worker: boolean } | string>();
  const [meAttempt, setMeAttempt] = useState(0);
  const focused = useIsFocused();
  useEffect(() => {
    if (!token || !focused) return;
    let active = true;
    getMe({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      ({ id, types }) => { if (active) setMe({ id, worker: types.includes('worker') }); },
      () => { if (active) setMe('unknown'); },
    );
    return () => { active = false; };
  }, [token, meAttempt, focused]);
  const id = typeof me === 'object' && me.worker ? me.id : undefined;
  const { result, retry } = useWorkerProfile(id, token);
  const retryMe = () => {
    setMe(undefined);
    setMeAttempt((previous) => previous + 1);
  };
  if (typeof me === 'object' && !me.worker) {
    return (
      <Screen>
        <Title>{t.title}</Title>
        <NotAllowedState message={t.notWorker} href="/choose-role" label={en.screenState.chooseRole} />
      </Screen>
    );
  }
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{t.note}</Body>
      <ScrollView contentContainerStyle={{ gap: space[3] }}>
        <ProfileBody
          result={token === null ? 'unauthenticated' : typeof me === 'string' ? me : result}
          onRetry={token ? (typeof me === 'string' ? retryMe : retry) : undefined}
        />
        {typeof result === 'object' && !(result instanceof ApiError) &&
          profilePrompts(result).map((prompt) => (
            <Button key={prompt.href} quiet label={prompt.text} onPress={() => router.push(prompt.href as never)} />
          ))}
        <Button label={t.editDetails} onPress={() => router.push('/basic-details')} />
        <Button label={t.manageCategories} onPress={() => router.push('/offerings')} />
        <Button quiet label={en.payoutAccount.title} onPress={() => router.push('/payout-account')} />
      </ScrollView>
    </Screen>
  );
}

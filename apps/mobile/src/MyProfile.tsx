import { ApiError } from '@jeeker/api-client';
import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { canVerifyId, firstScreen, type MeResponse, type UserType, type WorkerProfile } from '@jeeker/shared';
import { Link, useIsFocused, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadingState, RequestState } from './components/ScreenState';
import Icon from './Icon';
import MainTitle, { iconLinkStyle } from './MainTitle';
import { useMe } from './me';
import { useSession } from './session';
import { Body, Button, Screen, useTheme } from './signin/ui';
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

/** The pages that are reached from Profile. */
function Rows({ me, side }: { me: MeResponse; side?: UserType }) {
  const router = useRouter();
  const { colours } = useTheme();
  const worker = me.types.includes('worker');
  const client = me.types.includes('client');
  const other = side === 'client' ? 'worker' : 'client';
  const rows: [href: string, label: string][] = [];
  if (canVerifyId(me)) rows.push(['/verify-id', en.verifyId.title]);
  if (worker) rows.push(
    ['/applications', en.myApplications.title], ['/offerings', en.offerings.title],
    ['/earnings', en.earnings.title], ['/payout-account', en.payoutAccount.title],
  );
  if (client && worker) rows.push(['/payments', en.payments.title]);
  if (client || worker) rows.push(['/account', en.push.account]);
  rows.push(['/help', en.help.title]);
  if (client && worker) rows.push([firstScreen(other), other === 'client' ? en.nav.toClient : en.nav.toWorker]);
  return (
    <View>
      {rows.map(([href, label], index) => (
        // Profile is a tab, so `navigate` changes the tab or opens the page on top.
        <Pressable key={href} accessibilityRole="link" onPress={() => router.navigate(href as Href)}
          style={{
            minHeight: size.touchMin, justifyContent: 'center', paddingVertical: space[2],
            borderTopWidth: index ? 1 : 0, borderColor: colours.border,
          }}>
          <Text style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: colours.text }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** W-09: the rows to everything else and, for a worker, their public profile and what to fix. */
function Profile({ token }: { token: string | null | undefined }) {
  const router = useRouter();
  const { colours } = useTheme();
  const { reload, side } = useMe();
  // Always the account as it is now, never the stored copy.
  const [account, setAccount] = useState<MeResponse | ApiError | 'unknown'>();
  const [attempt, setAttempt] = useState(0);
  const focused = useIsFocused();
  useEffect(() => {
    if (!token || !focused) return;
    let active = true;
    reload().then(
      (me) => { if (active) setAccount(me); },
      (error: unknown) => {
        // A refresh that fails keeps the rows: they are the only way to those pages.
        if (active) setAccount((old) => (typeof old === 'object' && !(old instanceof ApiError) ? old : error instanceof ApiError ? error : 'unknown'));
      },
    );
    return () => { active = false; };
  }, [token, attempt, focused, reload]);
  const me = typeof account === 'object' && !(account instanceof ApiError) ? account : undefined;
  const worker = me?.types.includes('worker');
  const { result, retry } = useWorkerProfile(worker ? me?.id : undefined, token);
  const profile = typeof result === 'object' && !(result instanceof ApiError) ? result : undefined;
  const error = token === null ? 'unauthenticated' : me ? undefined : account as ApiError | 'unknown' | undefined;
  return (
    <Screen scroll tab>
      <MainTitle action={
        <Link href="/settings" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={en.settings.title} style={iconLinkStyle}>
            <Icon name="settings" colour={colours.text} />
          </Pressable>
        </Link>
      }>{t.title}</MainTitle>
      {!me || error ? (error
        ? <RequestState error={error} retry={token ? () => { setAccount(undefined); setAttempt((n) => n + 1); } : undefined} />
        : <LoadingState label={en.workerProfile.loading} />) : <>
        {/* A worker's public profile, below the rows, starts with the name. */}
        {!worker && me.first_name && <Text accessibilityRole="header" style={{ ...type.title2, color: colours.text }}>{me.first_name}</Text>}
        <Rows me={me} side={side} />
        {worker && <>
          <Body>{t.note}</Body>
          <ProfileBody result={result} onRetry={retry} />
        </>}
        {profile && profilePrompts(profile).map((prompt) => (
          <Button key={prompt.href} quiet label={prompt.text} onPress={() => router.push(prompt.href as Href)} />
        ))}
        <Button label={t.editDetails} onPress={() => router.push('/basic-details')} />
      </>}
    </Screen>
  );
}

export default function MyProfilePage() {
  const { token } = useSession();
  return <Profile key={token} token={token} />;
}

import { ApiError, getRecommendedJobs } from '@jeeker/api-client';
import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { canVerifyId, type RecommendedJobCard } from '@jeeker/shared';
import { Link, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import MainTitle from './MainTitle';
import { useMe } from './me';
import { NotificationBell } from './Notifications';
import { OpenJobRow } from './OpenJobRow';
import { useSession } from './session';
import { ErrorText, Screen, useTheme } from './signin/ui';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; code: string; failure?: ApiError }
  | { kind: 'ready'; jobs: RecommendedJobCard[] };

const t = en.forYou;

function ActionLink({ href, label }: { href: Href; label: string }) {
  const { colours } = useTheme();
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ ...type.button, fontFamily: fontFamily.text, color: colours.link }}>{label}</Text>
      </Pressable>
    </Link>
  );
}

export default function ForYou() {
  const { token } = useSession();
  return <Recommendations key={token} token={token} />;
}

function Recommendations({ token }: { token: string | null | undefined }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    getRecommendedJobs({ baseUrl: apiBaseUrl, getToken: () => token }, 'card').then(
      (jobs) => { if (active) setState({ kind: 'ready', jobs }); },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown', failure: error instanceof ApiError ? error : undefined });
      },
    );
    return () => { active = false; };
  }, [token, attempt]));

  const { me } = useMe();
  const jobs = state.kind === 'ready' ? state.jobs : undefined;
  return (
    <Screen tab>
      <FlatList
        data={jobs}
        keyExtractor={(job) => job.id}
        renderItem={({ item }) => <OpenJobRow job={item} />}
        initialNumToRender={6}
        windowSize={7}
        // The rows run to both edges of the screen. The header keeps the page margin.
        style={{ marginHorizontal: -size.screenMargin }}
        contentContainerStyle={{ paddingBottom: space[6] }}
        ListHeaderComponent={<View style={{ gap: space[4], paddingBottom: space[4], paddingHorizontal: size.screenMargin }}>
          <MainTitle action={<NotificationBell />}>{t.title}</MainTitle>
          {canVerifyId(me) && <ActionLink href="/verify-id" label={en.verifyId.title} />}
          {token === null ? <ErrorText>{errorText('unauthenticated')}</ErrorText> : (
            <>
              {state.kind === 'loading' && (
                <LoadingState label={en.browseJobs.loading} />
              )}
              {state.kind === 'error' && <RequestState error={state.failure ?? state.code} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} retry={() => {
                setState({ kind: 'loading' });
                setAttempt((count) => count + 1);
              }} />}
              {state.kind === 'ready' && !jobs?.length && (
                <EmptyState message={t.empty} action={<>
                  <ActionLink href="/offerings/add" label={t.addCategory} />
                  <ActionLink href="/browse" label={en.browseJobs.title} />
                </>} />
              )}
            </>
          )}
        </View>}
      />
    </Screen>
  );
}

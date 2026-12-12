import { ApiError, getRecommendedJobs } from '@jeeker/api-client';
import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import type { RecommendedJob } from '@jeeker/shared';
import { Link, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { OpenJobRow } from './OpenJobRow';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; code: string }
  | { kind: 'ready'; jobs: RecommendedJob[] };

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
    getRecommendedJobs({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (jobs) => { if (active) setState({ kind: 'ready', jobs }); },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown' });
      },
    );
    return () => { active = false; };
  }, [token, attempt]));

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        <Title>{t.title}</Title>
        {token === null ? <ErrorText>{errorText('unauthenticated')}</ErrorText> : (
          <>
            {state.kind === 'loading' && (
              <View accessibilityLiveRegion="polite"><Body>{en.browseJobs.loading}</Body></View>
            )}
            {state.kind === 'error' && (
              <>
                <ErrorText>{errorText(state.code)}</ErrorText>
                <Button quiet label={en.postJob.retry} onPress={() => {
                  setState({ kind: 'loading' });
                  setAttempt((count) => count + 1);
                }} />
              </>
            )}
            {state.kind === 'ready' && (state.jobs.length ? (
              state.jobs.map((job) => <OpenJobRow key={job.id} job={job} />)
            ) : (
              <>
                <View accessibilityLiveRegion="polite"><Body>{t.empty}</Body></View>
                <ActionLink href="/offerings/add" label={t.addCategory} />
                <ActionLink href="/browse" label={en.browseJobs.title} />
              </>
            ))}
          </>
        )}
        <ActionLink href="/" label={en.myJobs.home} />
      </ScrollView>
    </Screen>
  );
}

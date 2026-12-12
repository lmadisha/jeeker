import { ApiError, listThreads, watchChat } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { CHAT_LIST_POLL_SECONDS, formatJobStart, type ChatThreadSummary } from '@jeeker/shared';
import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { ApplicantAvatar } from './Applicants';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';
import { useChatVisible } from './useChatVisible';

const t = en.chat;

export default function Chats() {
  const { token } = useSession();
  return <ChatList key={token} token={token} />;
}

function ChatList({ token }: { token: string | null | undefined }) {
  const { colours } = useTheme();
  const visible = useChatVisible();
  const [threads, setThreads] = useState<ChatThreadSummary[]>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token || !visible) return;
    return watchChat(async (active) => {
      try {
        const threads = await listThreads({ baseUrl: apiBaseUrl, getToken: () => token });
        if (active()) {
          setThreads(threads);
          setError(undefined);
        }
      } catch (error) {
        if (!active()) return;
        const code = error instanceof ApiError ? error.code : 'unknown';
        if (['unauthenticated', 'permission_denied', 'id_not_verified'].includes(code)) setThreads(undefined);
        setError(code);
      }
    }, CHAT_LIST_POLL_SECONDS);
  }, [token, visible, attempt]);

  const failure = token === null ? 'unauthenticated' : error;
  return (
    <Screen>
      <Title>{t.messages}</Title>
      {!threads && !failure && <View accessibilityLiveRegion="polite"><Body>{t.loading}</Body></View>}
      {failure && <>
        {failure === 'id_not_verified' ? <NotVerified /> : <ErrorText>{errorText(failure)}</ErrorText>}
        {token && failure !== 'id_not_verified' && <Button quiet label={en.postJob.retry} onPress={() => setAttempt((n) => n + 1)} />}
      </>}
      {threads && <FlatList data={threads} keyExtractor={(thread) => thread.application_id}
        ListEmptyComponent={<Body>{t.emptyList}</Body>}
        renderItem={({ item: { application_id, job, other, last_message } }) => (
          <Link href={{ pathname: '/chats/[applicationId]', params: { applicationId: application_id } }} asChild>
            <Pressable accessibilityRole="link" style={{
              minHeight: size.touchMin, paddingVertical: space[3], flexDirection: 'row',
              alignItems: 'center', gap: space[3], borderBottomWidth: 1, borderColor: colours.border,
            }}>
              <ApplicantAvatar key={other.photo_url} name={other.first_name ?? t.other} photoUrl={other.photo_url} />
              <View style={{ flex: 1, gap: space[1] }}>
                <Text style={{ ...type.title3, color: colours.text }}>{other.first_name ?? t.other}</Text>
                <Text style={{ ...type.body, color: colours.text }}>{job.title}</Text>
                <Text numberOfLines={1} style={{ ...type.body, color: colours.textSecondary }}>{last_message?.body ?? t.noPreview}</Text>
                {last_message && <Text style={{ ...type.caption, color: colours.textSecondary }}>
                  {formatJobStart(last_message.created_at)}
                </Text>}
              </View>
            </Pressable>
          </Link>
        )}
      />}
      <Link href="/" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center' }}>
          <Text style={{ ...type.button, color: colours.link }}>{en.myJobs.home}</Text>
        </Pressable>
      </Link>
    </Screen>
  );
}

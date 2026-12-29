import { openChatThread, watchChat, type ChatThreadState, type OfflineQueue } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { CHAT_MESSAGE_MAX_CHARS, CHAT_POLL_SECONDS, formatJobStart } from '@jeeker/shared';
import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';

import { LoadingState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { ReportLink } from './ReportOrBlock';
import { useQueueSnapshot } from './offline-writes';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';
import { useChatVisible } from './useChatVisible';

const t = en.chat;

export default function ChatThread() {
  const { token, offlineQueue } = useSession();
  const { applicationId } = useLocalSearchParams<{ applicationId: string }>();
  return <Thread key={`${applicationId}:${token}`} applicationId={applicationId} token={token} queue={offlineQueue} />;
}

function Thread({ applicationId, token, queue }: { applicationId: string; token: string | null | undefined; queue?: OfflineQueue }) {
  const offline = useQueueSnapshot(queue);
  const waiting = offline.waiting.flatMap((entry) => entry.kind === 'sendMessage' && entry.target === applicationId ? [entry] : []);
  const { colours } = useTheme();
  const visible = useChatVisible();
  const [state, setState] = useState<ChatThreadState>({});
  const [value, setValue] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [typing, setTyping] = useState(false);
  const [thread] = useState(() => openChatThread({ baseUrl: apiBaseUrl, getToken: () => token ?? null }, applicationId, setState, queue));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const nearEnd = useRef(true);
  // On the next frame, because Android runs a scroll before it applies the new height of the list.
  const showNewest = (animated: boolean) => {
    if (nearEnd.current) requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated }));
  };

  useEffect(() => {
    for (const entry of offline.sent) {
      if (entry.kind === 'sendMessage' && entry.target === applicationId) thread.accept(entry.message);
    }
  }, [offline.sent, thread, applicationId]);

  useEffect(() => {
    if (visible && token) return watchChat(thread.refresh, CHAT_POLL_SECONDS);
  }, [visible, token, thread, attempt]);

  // With the keyboard open, a small iPhone has no room for the heading and a message of several lines, least of all
  // offline. Android does not send these two events.
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardWillShow', () => setTyping(true));
    const hidden = Keyboard.addListener('keyboardWillHide', () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  const { me, otherId, messages, pending, writable } = state;
  const error = token === null ? 'unauthenticated' : state.error;
  const tooLong = [...value.trim()].length > CHAT_MESSAGE_MAX_CHARS;
  const bubble = (own: boolean) => ({
    alignSelf: own ? 'flex-end' as const : 'flex-start' as const,
    maxWidth: '85%' as const, padding: space[3], borderRadius: radius.md,
    backgroundColor: own ? colours.selected : colours.surface,
  });

  return (
    <Screen>
      <View style={{ flex: 1, gap: space[2] }}>
        <Link href="/chats" dismissTo asChild>
          <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center', alignSelf: 'flex-start' }}>
            <Text style={{ ...type.button, color: colours.link }}>{t.messages}</Text>
          </Pressable>
        </Link>
        {!typing && <>
          <Title>{t.conversation}</Title>
          {otherId && <ReportLink targetType="user" targetId={otherId} />}
        </>}
        {!messages && !error && <LoadingState label={t.loading} />}
        {error && <>
          {error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{error === 'not_found' ? t.notFound : errorText(error)}</ErrorText>}
          {token && error !== 'id_not_verified' && <Button quiet label={en.postJob.retry} onPress={() => setAttempt((n) => n + 1)} />}
        </>}
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[2] }}
          onScroll={({ nativeEvent: { contentSize, contentOffset, layoutMeasurement } }) => {
            nearEnd.current = contentSize.height - contentOffset.y - layoutMeasurement.height <= size.touchMin;
          }}
          onLayout={() => showNewest(false)}
          onContentSizeChange={() => showNewest(true)}>
          {messages?.length === 0 && !pending && !waiting.length && <Body>{t.emptyThread}</Body>}
          {messages?.map((message) => (
            <View key={message.id} style={bubble(message.sender_id === me)}>
              <Body secondary={false}>{message.body}</Body>
              <Text style={{ ...type.caption, color: colours.textSecondary }}>{formatJobStart(message.created_at)}</Text>
            </View>
          ))}
          {waiting.filter(({ key }) => key !== pending?.key).map(({ key, body }) => <View key={key} style={bubble(true)}>
            <Body secondary={false}>{body}</Body>
            <Body live>{en.offlineQueue.messageWaiting}</Body>
          </View>)}
          {pending && <View style={bubble(true)}>
            <Body secondary={false}>{pending.body}</Body>
            {pending.error ? <>
              <ErrorText>{['network_error', 'blocked', 'offline_queue_unavailable', 'rate_limited'].includes(pending.error) ? errorText(pending.error) : t.sendFailed}</ErrorText>
              {writable && <Button action="sendMessage" quiet label={t.retrySend} onPress={thread.retry} />}
            </> : <Body>{t.sending}</Body>}
          </View>}
        </ScrollView>
        {writable === false && <View accessibilityLiveRegion="polite"><Body>{t.closed}</Body></View>}
        {writable && <>
          <Field label={t.composer} value={value} onChangeText={setValue} multiline
            style={{ maxHeight: size.controlLg * 2 }}
            error={tooLong ? t.tooLong.replace('{max}', String(CHAT_MESSAGE_MAX_CHARS)) : undefined} />
          <Button action="sendMessage" label={t.send} disabled={!value.trim() || !!pending || tooLong} onPress={() => {
            nearEnd.current = true;
            if (thread.send(value)) setValue('');
          }} />
        </>}
      </View>
    </Screen>
  );
}

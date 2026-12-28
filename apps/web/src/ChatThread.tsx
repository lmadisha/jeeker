'use client';

import { openChatThread, watchChat, type ChatThreadState, type OfflineQueue } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { CHAT_MESSAGE_MAX_CHARS, CHAT_POLL_SECONDS, formatJobStart } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { LoadingState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { ReportLink } from './ReportOrBlock';
import { useQueueSnapshot } from './offline-writes';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, c, ErrorText, Screen, text, TextArea, Title } from './signin/ui';
import { useChatVisible } from './useChatVisible';

const t = en.chat;

export function ChatThreadView({ me, otherId, messages, writable, pending, waiting = [], error, value, onValue, onSend, onRetrySend, onRetry }: ChatThreadState & {
  value: string;
  waiting?: { key: string; body: string }[];
  onValue?: (value: string) => void;
  onSend?: () => void;
  onRetrySend?: () => void;
  onRetry?: () => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const nearEnd = useRef(true);
  useEffect(() => {
    if (nearEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, pending, waiting.length]);
  const tooLong = [...value.trim()].length > CHAT_MESSAGE_MAX_CHARS;
  const bubble = (own: boolean) => ({
    alignSelf: own ? 'flex-end' : 'flex-start',
    maxWidth: '85%', padding: space[3], borderRadius: radius.md,
    backgroundColor: c(own ? 'selected' : 'surface'),
    overflowWrap: 'anywhere' as const, whiteSpace: 'pre-wrap' as const,
  });

  return (
    <Screen>
      <Link href="/chats" className="jk-btn" style={{ ...text(type.button), minHeight: size.touchMin, lineHeight: `${size.touchMin}px`, color: c('link'), alignSelf: 'flex-start' }}>
        {t.messages}
      </Link>
      <Title>{t.conversation}</Title>
      {otherId && <ReportLink targetType="user" targetId={otherId} />}
      {!messages && !error && <LoadingState label={t.loading} />}
      {error && <>
        {error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{error === 'not_found' ? t.notFound : errorText(error)}</ErrorText>}
        {onRetry && error !== 'id_not_verified' && <Button quiet label={en.postJob.retry} onClick={onRetry} />}
      </>}
      {messages?.length === 0 && !pending && !waiting.length && <Body>{t.emptyThread}</Body>}
      {(!!messages?.length || !!waiting.length || pending) && (
        <ol ref={list} role="log" aria-label={t.messages} onScroll={({ currentTarget }) => {
          nearEnd.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight <= size.touchMin;
        }} style={{ listStyle: 'none', margin: 0, padding: 0, overflowY: 'auto', maxHeight: '50dvh', display: 'flex', flexDirection: 'column', gap: space[2] }}>
          {messages?.map((message) => (
            <li key={message.id} style={bubble(message.sender_id === me)}>
              <Body>{message.body}</Body>
              <time dateTime={message.created_at} style={{ ...text(type.caption), color: c('textSecondary') }}>
                {formatJobStart(message.created_at)}
              </time>
            </li>
          ))}
          {waiting.filter(({ key }) => key !== pending?.key).map(({ key, body }) => <li key={key} style={bubble(true)}>
            <Body>{body}</Body>
            <Body>{en.offlineQueue.messageWaiting}</Body>
          </li>)}
          {pending && <li style={bubble(true)}>
            <Body>{pending.body}</Body>
            {pending.error ? <>
              <ErrorText>{['network_error', 'blocked', 'offline_queue_unavailable', 'rate_limited'].includes(pending.error) ? errorText(pending.error) : t.sendFailed}</ErrorText>
              {writable && <Button action="sendMessage" quiet label={t.retrySend} onClick={onRetrySend} />}
            </> : <Body>{t.sending}</Body>}
          </li>}
        </ol>
      )}
      {writable === false && <div role="status"><Body>{t.closed}</Body></div>}
      {writable && <form onSubmit={(event) => {
        event.preventDefault();
        nearEnd.current = true;
        onSend?.();
      }} style={{ display: 'grid', gap: space[2] }}>
        <TextArea label={t.composer} value={value} onChange={(event) => onValue?.(event.target.value)} error={tooLong} />
        {tooLong && <ErrorText>{t.tooLong.replace('{max}', String(CHAT_MESSAGE_MAX_CHARS))}</ErrorText>}
        <Button action="sendMessage" submit label={t.send} disabled={!value.trim() || !!pending || tooLong} />
      </form>}
    </Screen>
  );
}

export default function ChatThread() {
  const { token, offlineQueue } = useSession();
  const { applicationId } = useParams<{ applicationId: string }>();
  return <Thread key={`${applicationId}:${token}`} applicationId={applicationId} token={token} queue={offlineQueue} />;
}

function Thread({ applicationId, token, queue }: { applicationId: string; token: string | null | undefined; queue?: OfflineQueue }) {
  const offline = useQueueSnapshot(queue);
  const waiting = offline.waiting.flatMap((entry) => entry.kind === 'sendMessage' && entry.target === applicationId ? [entry] : []);
  const visible = useChatVisible();
  const [state, setState] = useState<ChatThreadState>({});
  const [value, setValue] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [thread] = useState(() => openChatThread({ baseUrl: apiBaseUrl, getToken: () => token ?? null }, applicationId, setState, queue));

  useEffect(() => {
    for (const entry of offline.sent) {
      if (entry.kind === 'sendMessage' && entry.target === applicationId) thread.accept(entry.message);
    }
  }, [offline.sent, thread, applicationId]);

  useEffect(() => {
    if (visible && token) return watchChat(thread.refresh, CHAT_POLL_SECONDS);
  }, [visible, token, thread, attempt]);

  return <ChatThreadView {...state} waiting={waiting} value={value} onValue={setValue}
    error={token === null ? 'unauthenticated' : state.error}
    onSend={() => { if (thread.send(value)) setValue(''); }}
    onRetrySend={thread.retry}
    onRetry={token ? () => setAttempt((n) => n + 1) : undefined} />;
}

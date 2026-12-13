'use client';

import { ApiError, listThreads, watchChat } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { CHAT_LIST_POLL_SECONDS, formatJobStart, type ChatThreadSummary } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { ApplicantAvatar } from './Applicants';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { c, Screen, text, Title } from './signin/ui';
import { useChatVisible } from './useChatVisible';

const t = en.chat;

export function ChatsView({ threads, error, onRetry }: {
  threads?: ChatThreadSummary[];
  error?: string | ApiError;
  onRetry?: () => void;
}) {
  return (
    <Screen>
      <Title>{t.messages}</Title>
      {!threads && !error && <LoadingState label={t.loading} />}
      {error && <RequestState error={error} retry={onRetry} />}
      {threads?.length === 0 && <EmptyState message={t.emptyList} action={<Link href="/bookings" className="jk-btn" style={{ display: 'inline-grid', alignItems: 'center', minHeight: size.touchMin, color: c('link') }}>{en.screenState.viewBookings}</Link>} />}
      {!!threads?.length && <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {threads.map(({ application_id, job, other, last_message }) => (
          <li key={application_id} style={{ borderBottom: `1px solid ${c('border')}` }}>
            <Link href={`/chats/${application_id}`} className="jk-btn" style={{
              minHeight: size.touchMin, paddingBlock: space[3], display: 'flex',
              alignItems: 'center', gap: space[3], color: c('text'), textDecoration: 'none',
            }}>
              <ApplicantAvatar key={other.photo_url} name={other.first_name ?? t.other} photoUrl={other.photo_url} />
              <div style={{ minWidth: 0, flex: 1, display: 'grid', gap: space[1] }}>
                <strong style={{ ...text(type.title3), overflowWrap: 'anywhere' }}>{other.first_name ?? t.other}</strong>
                <span style={{ ...text(type.body), overflowWrap: 'anywhere' }}>{job.title}</span>
                <span style={{ ...text(type.body), color: c('textSecondary'), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {last_message?.body ?? t.noPreview}
                </span>
              </div>
              {last_message && <time dateTime={last_message.created_at} style={{ ...text(type.caption), color: c('textSecondary') }}>
                {formatJobStart(last_message.created_at)}
              </time>}
            </Link>
          </li>
        ))}
      </ul>}
      <Link href="/" className="jk-btn" style={{ ...text(type.button), minHeight: size.touchMin, lineHeight: `${size.touchMin}px`, color: c('link') }}>
        {en.myJobs.home}
      </Link>
    </Screen>
  );
}

export default function Chats() {
  const { token } = useSession();
  return <ChatList key={token} token={token} />;
}

function ChatList({ token }: { token: string | null | undefined }) {
  const visible = useChatVisible();
  const [threads, setThreads] = useState<ChatThreadSummary[]>();
  const [error, setError] = useState<string | ApiError>();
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
        setError(error instanceof ApiError ? error : code);
      }
    }, CHAT_LIST_POLL_SECONDS);
  }, [token, visible, attempt]);

  return <ChatsView threads={threads} error={token === null ? 'unauthenticated' : error}
    onRetry={token ? () => setAttempt((n) => n + 1) : undefined} />;
}

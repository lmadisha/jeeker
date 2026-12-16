'use client';

import { ApiError, blocksOfflineAction, listNotifications, markNotificationsRead, watchChat } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, notificationText } from '@jeeker/i18n';
import { formatJobStart, NOTIFICATIONS_POLL_SECONDS, type AppNotification } from '@jeeker/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useOffline } from './connectivity';
import { useSession } from './session';
import { Body, Button, c, Screen, text, Title } from './signin/ui';
import { useChatVisible } from './useChatVisible';

const t = en.notifications;

export function NotificationsView({ items, unread = 0, error, hasMore, loadingMore, onOpen, onMarkAll, onLoadMore, onRetry }: {
  items?: AppNotification[];
  unread?: number;
  error?: string | ApiError;
  hasMore?: boolean;
  loadingMore?: boolean;
  onOpen?: (notification: AppNotification) => void;
  onMarkAll?: () => void;
  onLoadMore?: () => void;
  onRetry?: () => void;
}) {
  return (
    <Screen>
      <Title>{t.title}</Title>
      {!items && !error && <LoadingState label={t.loading} />}
      {error && <RequestState error={error} fallback={t.error} retry={onRetry} />}
      {items && unread > 0 && <Button action="write" quiet label={t.markAll} onClick={onMarkAll} />}
      {items?.length === 0 && <EmptyState message={t.empty} action={<><Body>{t.emptyHint}</Body>{onRetry && <Button quiet label={en.screenState.checkNotifications} onClick={onRetry} />}</>} />}
      {!!items?.length && <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {items.map((item) => {
          const { title, body } = notificationText(item.kind, item.params);
          const isUnread = item.read_at === null;
          return (
            <li key={item.id} style={{ borderBottom: `1px solid ${c('border')}` }}>
              <Link href={item.path} onClick={() => onOpen?.(item)} className="jk-btn" style={{
                minHeight: size.touchMin, paddingBlock: space[3], display: 'flex', alignItems: 'center',
                gap: space[3], color: c('text'), textDecoration: 'none',
              }}>
                <span aria-hidden style={{
                  width: space[2], height: space[2], borderRadius: radius.full, flexShrink: 0,
                  background: isUnread ? c('link') : c('clear'),
                }} />
                <div style={{ minWidth: 0, flex: 1, display: 'grid', gap: space[1] }}>
                  <strong style={{ ...text(type.title3), fontWeight: isUnread ? 700 : 400 }}>
                    {isUnread && <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{t.unread}: </span>}
                    {title}
                  </strong>
                  <span style={{ ...text(type.body), overflowWrap: 'anywhere' }}>{body}</span>
                </div>
                <time dateTime={item.created_at} style={{ ...text(type.caption), color: c('textSecondary') }}>
                  {formatJobStart(item.created_at)}
                </time>
              </Link>
            </li>
          );
        })}
      </ul>}
      {hasMore && <Button quiet label={t.loadMore} disabled={loadingMore} onClick={onLoadMore} />}
      <Link href="/" className="jk-btn" style={{ ...text(type.button), minHeight: size.touchMin, lineHeight: `${size.touchMin}px`, color: c('link') }}>
        {en.myJobs.home}
      </Link>
    </Screen>
  );
}

/** Keeps the first page fresh while the tab is visible. Older pages load on request. */
function useNotifications(token: string | null | undefined, enabled = true) {
  const visible = useChatVisible();
  const [first, setFirst] = useState<{ notifications: AppNotification[]; unread: number; next_cursor: string | null }>();
  const [older, setOlder] = useState<{ items: AppNotification[]; cursor: string | null }>();
  const firstPageVersion = useRef(0);
  const [error, setError] = useState<string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    if (!token || !visible || !enabled) return;
    return watchChat(async (active) => {
      try {
        const page = await listNotifications({ baseUrl: apiBaseUrl, getToken: () => token });
        if (active()) {
          firstPageVersion.current++;
          setFirst(page);
          setOlder(undefined);
          setError(undefined);
        }
      } catch (e) {
        if (active()) setError(e instanceof ApiError ? e : 'unknown');
      }
    }, NOTIFICATIONS_POLL_SECONDS);
  }, [token, visible, enabled, attempt]);

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  const cursor = older ? older.cursor : first?.next_cursor ?? null;
  const loadMore = useCallback(async () => {
    if (!token || !cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    const version = firstPageVersion.current;
    setLoadingMore(true);
    try {
      const page = await listNotifications({ baseUrl: apiBaseUrl, getToken: () => token }, cursor);
      if (version !== firstPageVersion.current) return;
      setOlder((o) => ({ items: [...(o?.items ?? []), ...page.notifications], cursor: page.next_cursor }));
      setError(undefined);
    } catch (e) {
      if (version === firstPageVersion.current) setError(e instanceof ApiError ? e : 'unknown');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [token, cursor]);
  return { first, older, cursor, error, loadingMore, loadMore, refresh, setFirst, setOlder, setError };
}

export default function Notifications() {
  const { token } = useSession();
  return <NotificationList key={token} token={token} />;
}

function NotificationList({ token }: { token: string | null | undefined }) {
  const disableWrites = blocksOfflineAction(useOffline(), 'write');
  const { first, older, cursor, error, loadingMore, loadMore, refresh, setFirst, setOlder, setError } = useNotifications(token);
  const items = first && [...first.notifications, ...(older?.items ?? [])];
  const client = { baseUrl: apiBaseUrl, getToken: () => token ?? null };

  function open(item: AppNotification) {
    if (disableWrites || item.read_at !== null) return;
    const readAt = new Date().toISOString();
    const mark = (row: AppNotification) => row.id === item.id ? { ...row, read_at: readAt } : row;
    setFirst((f) => f && { ...f, unread: Math.max(0, f.unread - 1), notifications: f.notifications.map(mark) });
    setOlder((o) => o && { ...o, items: o.items.map(mark) });
    void markNotificationsRead(client, { ids: [item.id] }).catch(() => undefined);
  }

  async function markAll() {
    try {
      await markNotificationsRead(client, { all: true });
      const readAt = new Date().toISOString();
      const mark = (row: AppNotification) => ({ ...row, read_at: row.read_at ?? readAt });
      setFirst((f) => f && { ...f, unread: 0, notifications: f.notifications.map(mark) });
      setOlder((o) => o && { ...o, items: o.items.map(mark) });
    } catch (e) {
      setError(e instanceof ApiError ? e : 'unknown');
    }
  }

  return <NotificationsView items={items} unread={first?.unread} hasMore={!!cursor} loadingMore={loadingMore}
    error={token === null ? 'unauthenticated' : error} onOpen={open} onMarkAll={() => void markAll()}
    onLoadMore={() => void loadMore()} onRetry={token ? refresh : undefined} />;
}

/** The bell in the signed-in navigation. Polls the unread count while the page is visible. */
export function NotificationBell({ token }: { token: string }) {
  const visible = useChatVisible();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!visible) return;
    return watchChat(async (active) => {
      const page = await listNotifications({ baseUrl: apiBaseUrl, getToken: () => token });
      if (active()) setUnread(page.unread);
    }, NOTIFICATIONS_POLL_SECONDS);
  }, [token, visible]);
  return <BellLink unread={unread} />;
}

export function BellLink({ unread }: { unread: number }) {
  return (
    <Link href="/notifications" className="jk-btn" aria-label={unread ? t.bellUnread.replace('{count}', String(unread)) : t.bell}
      style={{ ...text(type.button), minHeight: size.touchMin, display: 'inline-flex', alignItems: 'center', gap: space[2], color: c('link') }}>
      {t.bell}{unread > 0 && <span style={{ ...text(type.caption), background: c('link'), color: c('canvas'), borderRadius: radius.full, paddingInline: space[2] }}>
        {unread > 99 ? '99+' : unread}
      </span>}
    </Link>
  );
}

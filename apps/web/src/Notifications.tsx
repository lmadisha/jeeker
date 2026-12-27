'use client';

import { ApiError, blocksOfflineAction, listNotifications, markNotificationsRead, watchChat } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, notificationText } from '@jeeker/i18n';
import { firstScreen, formatJobStart, NOTIFICATIONS_POLL_SECONDS, type AppNotification } from '@jeeker/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useOffline } from './connectivity';
import Icon from './Icon';
import { iconLinkStyle } from './MainTitle';
import { useMe } from './me';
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
  const { side } = useMe();
  return (
    <Screen>
      <PageLink href={side ? firstScreen(side) : '/'} className="jk-phone-only" />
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
  const { refreshUnread } = useMe();

  function open(item: AppNotification) {
    if (disableWrites || item.read_at !== null) return;
    const readAt = new Date().toISOString();
    const mark = (row: AppNotification) => row.id === item.id ? { ...row, read_at: readAt } : row;
    setFirst((f) => f && { ...f, unread: Math.max(0, f.unread - 1), notifications: f.notifications.map(mark) });
    setOlder((o) => o && { ...o, items: o.items.map(mark) });
    void markNotificationsRead(client, { ids: [item.id] }).then(refreshUnread).catch(() => undefined);
  }

  async function markAll() {
    try {
      await markNotificationsRead(client, { all: true });
      const readAt = new Date().toISOString();
      const mark = (row: AppNotification) => ({ ...row, read_at: row.read_at ?? readAt });
      setFirst((f) => f && { ...f, unread: 0, notifications: f.notifications.map(mark) });
      setOlder((o) => o && { ...o, items: o.items.map(mark) });
      void refreshUnread();
    } catch (e) {
      setError(e instanceof ApiError ? e : 'unknown');
    }
  }

  return <NotificationsView items={items} unread={first?.unread} hasMore={!!cursor} loadingMore={loadingMore}
    error={token === null ? 'unauthenticated' : error} onOpen={open} onMarkAll={() => void markAll()}
    onLoadMore={() => void loadMore()} onRetry={token ? refresh : undefined} />;
}

/** The bell in the signed-in navigation. */
export function NotificationBell() {
  return <BellLink unread={useMe().unread} />;
}

export function BellLink({ unread }: { unread: number }) {
  return (
    <Link href="/notifications" className="jk-btn jk-phone-only" aria-label={unread ? t.bellUnread.replace('{count}', String(unread)) : t.bell}
      style={iconLinkStyle}>
      <Icon name="notifications" />
      {unread > 0 && <span style={{
        ...text(type.caption), position: 'absolute', top: 0, insetInlineEnd: 0, background: c('link'), color: c('canvas'),
        borderRadius: radius.full, paddingInline: space[1],
      }}>{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}

import { ApiError, blocksOfflineAction, listNotifications, markNotificationsRead, watchChat } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, notificationText } from '@jeeker/i18n';
import { formatJobStart, isAppPath, NOTIFICATIONS_POLL_SECONDS, type AppNotification } from '@jeeker/shared';
import { Link, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { Back } from './components/Back';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useOffline } from './connectivity';
import Icon from './Icon';
import { iconLinkStyle } from './MainTitle';
import { useMe } from './me';
import { openPage } from './openPage';
import { useSession } from './session';
import { Body, Button, Screen, Title, useTheme } from './signin/ui';
import { useChatVisible } from './useChatVisible';

const t = en.notifications;

export default function Notifications() {
  const { token } = useSession();
  return <NotificationList key={token} token={token} />;
}

function NotificationList({ token }: { token: string | null | undefined }) {
  const disableWrites = blocksOfflineAction(useOffline(), 'write');
  const { colours } = useTheme();
  const router = useRouter();
  const visible = useChatVisible();
  const { refreshUnread } = useMe();
  const [first, setFirst] = useState<{ notifications: AppNotification[]; unread: number; next_cursor: string | null }>();
  const [older, setOlder] = useState<{ items: AppNotification[]; cursor: string | null }>();
  const firstPageVersion = useRef(0);
  const [error, setError] = useState<string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const client = { baseUrl: apiBaseUrl, getToken: () => token ?? null };

  useEffect(() => {
    if (!token || !visible) return;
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
  }, [token, visible, attempt]);

  const cursor = older ? older.cursor : first?.next_cursor ?? null;
  const items = first && [...first.notifications, ...(older?.items ?? [])];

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

  function open(item: AppNotification) {
    if (!disableWrites && item.read_at === null) {
      const readAt = new Date().toISOString();
      const mark = (row: AppNotification) => row.id === item.id ? { ...row, read_at: readAt } : row;
      setFirst((f) => f && { ...f, unread: Math.max(0, f.unread - 1), notifications: f.notifications.map(mark) });
      setOlder((o) => o && { ...o, items: o.items.map(mark) });
      void markNotificationsRead(client, { ids: [item.id] }).then(refreshUnread).catch(() => undefined);
    }
    if (isAppPath(item.path)) openPage(router, item.path as Href);
  }

  async function markAll() {
    try {
      await markNotificationsRead(client, { all: true });
      refreshUnread();
      const readAt = new Date().toISOString();
      const mark = (row: AppNotification) => ({ ...row, read_at: row.read_at ?? readAt });
      setFirst((f) => f && { ...f, unread: 0, notifications: f.notifications.map(mark) });
      setOlder((o) => o && { ...o, items: o.items.map(mark) });
    } catch (e) {
      setError(e instanceof ApiError ? e : 'unknown');
    }
  }

  const failure = token === null ? 'unauthenticated' : error;
  return (
    <Screen>
      <Title>{t.title}</Title>
      {!items && !failure && <LoadingState label={t.loading} />}
      {failure && <RequestState error={failure} fallback={t.error} retry={token ? () => setAttempt((n) => n + 1) : undefined} />}
      {!!first?.unread && <Button action="write" quiet label={t.markAll} onPress={() => void markAll()} />}
      {items && <FlatList data={items} keyExtractor={(item) => item.id}
        ListEmptyComponent={<EmptyState message={t.empty} action={<><Body>{t.emptyHint}</Body><Button quiet label={en.screenState.checkNotifications} onPress={() => setAttempt((n) => n + 1)} /></>} />}
        onEndReached={() => void loadMore()}
        ListFooterComponent={cursor ? <Button quiet label={t.loadMore} disabled={loadingMore} onPress={() => void loadMore()} /> : undefined}
        renderItem={({ item }) => {
          const { title, body } = notificationText(item.kind, item.params);
          const unread = item.read_at === null;
          return (
            <Pressable accessibilityRole="link" accessibilityLabel={`${unread ? `${t.unread}: ` : ''}${title}. ${body}`}
              onPress={() => open(item)} style={{
                minHeight: size.touchMin, paddingVertical: space[3], flexDirection: 'row',
                alignItems: 'center', gap: space[3], borderBottomWidth: 1, borderColor: colours.border,
              }}>
              <View style={{
                width: space[2], height: space[2], borderRadius: radius.full,
                backgroundColor: unread ? colours.link : colours.clear,
              }} />
              <View style={{ flex: 1, gap: space[1] }}>
                <Text style={{ ...type.title3, fontWeight: unread ? '700' : '400', color: colours.text }}>{title}</Text>
                <Text style={{ ...type.body, color: colours.text }}>{body}</Text>
                <Text style={{ ...type.caption, color: colours.textSecondary }}>{formatJobStart(item.created_at)}</Text>
              </View>
            </Pressable>
          );
        }}
      />}
      <Back />
    </Screen>
  );
}

/** The bell beside a title. The account provider keeps the count. */
export function NotificationBell() {
  const { colours } = useTheme();
  const { unread } = useMe();
  return (
    <Link href="/notifications" asChild>
      <Pressable accessibilityRole="link"
        accessibilityLabel={unread ? t.bellUnread.replace('{count}', String(unread)) : t.bell}
        style={iconLinkStyle}>
        <Icon name="notifications" colour={colours.text} />
        {unread > 0 && <View style={{
          position: 'absolute', top: space[1], right: 0, paddingHorizontal: space[1],
          backgroundColor: colours.link, borderRadius: radius.full,
        }}>
          <Text maxFontSizeMultiplier={1.2} style={{ ...type.caption, color: colours.canvas }}>{unread > 99 ? '99+' : unread}</Text>
        </View>}
      </Pressable>
    </Link>
  );
}

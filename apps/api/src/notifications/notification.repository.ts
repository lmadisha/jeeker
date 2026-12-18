import type { NotificationKind, NotificationsPage } from '@jeeker/shared';

import messages from '../../../../packages/i18n/src/en.json';
import type { PushAdapter } from '../adapters/push';
import type { DeviceRepository } from '../devices/device.repository';
import { createNotifyUser } from '../devices/notify';

/** One event's notification for one person. Never include phone numbers, addresses or message text. */
export interface Notice {
  userId: string;
  kind: NotificationKind;
  /** The app route the notification opens. */
  path: string;
  params: { job_title?: string; certificateId?: string };
}

/** Called once per stored notification, after its event committed. */
export type NoticeSink = ((notice: Notice) => Promise<void>) & { afterCommit?: () => void };

/** Calls the sink for each stored notice after commit. A sink problem never reaches the event. */
export async function emitNotices(sink: NoticeSink | undefined, notices: Notice[]) {
  if (!sink) return;
  try {
    sink.afterCommit?.();
  } catch {
    console.error('Notification follow-up failed');
  }
  await Promise.all(notices.map(async (notice) => {
    try {
      await sink(notice);
    } catch {
      console.error('Notification push failed');
    }
  }));
}

export type NoticeCursor = { created_at: string; id: string };

/** Reads and marks read for the signed-in user. Writing a notification is part of each event's repository. */
export interface NotificationRepository {
  list(userId: string, before: NoticeCursor | null): Promise<NotificationsPage>;
  markRead(userId: string, input: { ids: string[] } | { all: true }): Promise<void>;
}

export function parseNoticeCursor(value: string): NoticeCursor | null {
  const match = value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i);
  return match && Number.isFinite(Date.parse(match[1]!)) ? { created_at: match[1]!, id: match[2]!.toLowerCase() } : null;
}

export const noticeCursor = ({ created_at, id }: NoticeCursor) => `${created_at}_${id}`;

/** The push title and body, from the same en.json text the list shows. */
export function pushText({ kind, params }: Notice) {
  const { title, body } = messages.notifications[kind];
  return {
    title,
    body: body.replace('{job}', params.job_title || messages.notifications.fallbackJob),
  };
}

export function createNoticePush(
  devices: DeviceRepository | undefined, push: PushAdapter, afterCommit?: () => void,
): NoticeSink | undefined {
  if (!devices && !afterCommit) return;
  const notifyUser = devices && createNotifyUser(devices, push);
  const sink: NoticeSink = async (notice) => {
    await notifyUser?.(notice.userId, { ...pushText(notice), data: { path: notice.path } });
  };
  if (afterCommit) sink.afterCommit = afterCommit;
  return sink;
}

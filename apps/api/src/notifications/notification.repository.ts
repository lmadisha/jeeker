import { NOTIFICATION_PREVIEW_MAX_CHARS, type NotificationKind, type NotificationsPage } from '@jeeker/shared';

import messages from '../../../../packages/i18n/src/en.json';
import type { PushAdapter } from '../adapters/push';
import type { DeviceRepository } from '../devices/device.repository';
import { createNotifyUser } from '../devices/notify';

/** One event's notification for one person. Never put a phone, an address or a whole message in it. */
export interface Notice {
  userId: string;
  kind: NotificationKind;
  /** The app route the notification opens. */
  path: string;
  params: { job_title?: string };
  /** Chat only. Used for the push and never stored. */
  preview?: string;
}

/** Called once per stored notification, after its event committed. */
export type NoticeSink = (notice: Notice) => void;

/** Calls the sink for each stored notice after commit. A sink problem never reaches the event. */
export function emitNotices(sink: NoticeSink | undefined, notices: Notice[]) {
  for (const notice of notices) {
    try {
      sink?.(notice);
    } catch {
      console.error('Notification push failed');
    }
  }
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

const preview = (text: string) => {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  return chars.length > NOTIFICATION_PREVIEW_MAX_CHARS
    ? `${chars.slice(0, NOTIFICATION_PREVIEW_MAX_CHARS - 1).join('')}…` : chars.join('');
};

/** The push title and body, from the same en.json text the list shows. A chat push shows a short preview. */
export function pushText({ kind, params, preview: text }: Notice) {
  const { title, body } = messages.notifications[kind];
  return {
    title,
    body: text ? preview(text) : body.replace('{job}', params.job_title || messages.notifications.fallbackJob),
  };
}

/** Best effort: a failed push never fails the event that caused it. */
export function createNoticePush(devices: DeviceRepository, push: PushAdapter): NoticeSink {
  const notifyUser = createNotifyUser(devices, push);
  return (notice) => {
    void notifyUser(notice.userId, { ...pushText(notice), data: { path: notice.path } })
      .catch(() => console.error('Notification push failed'));
  };
}

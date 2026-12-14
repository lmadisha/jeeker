export const NOTIFICATION_KINDS = ['application', 'hire', 'payment', 'message', 'cancellation',
  'id_document_approved', 'id_document_rejected', 'certificate_approved', 'certificate_rejected', 'job_released', 'job_removed'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export function isRequiredNotice(kind: NotificationKind): boolean {
  return kind === 'payment' || kind === 'cancellation';
}

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** The app route to open, for example /bookings/<id>. */
  path: string;
  /** Values that fill the text, for example the job title. Never a phone, an address or a message body. */
  params: { job_title?: string };
  read_at: string | null;
  created_at: string;
}

export interface NotificationsPage {
  notifications: AppNotification[];
  unread: number;
  next_cursor: string | null;
}

export type MarkNotificationsRead = { ids: string[] } | { all: true };

/** A route inside the app, for example /bookings/<id>. Anything else (a link out, a double slash) is refused. */
export function isAppPath(path: unknown): path is string {
  return typeof path === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(path) && !path.startsWith('//');
}

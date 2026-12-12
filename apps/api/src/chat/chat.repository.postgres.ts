import { CHAT_MESSAGES_LIMIT, CHAT_THREADS_LIMIT, type ChatMessage } from '@jeeker/shared';

import { isBlockedBetween } from '../blocks/block.repository.postgres';
import type { Db } from '../db';
import { isJobId } from '../jobs/job.input';
import { insertNotice } from '../notifications/notification.repository.postgres';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import { chatMessageId, type ChatRepository, type ThreadRow } from './chat.repository';

// Retain Postgres timestamp precision. UUID cursors also use the ID as a tie-breaker.
const isoTime = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const messageColumns = `id, sender_id, body, ${isoTime('created_at')} as created_at`;

export class PostgresChatRepository implements ChatRepository {
  constructor(private readonly db: Db, private readonly onNotice?: NoticeSink) {}

  findParty(userId: string, applicationId: string) {
    return this.db.asUser(userId, async (tx) => {
      const result = await tx.query('select 1 from public.chat_thread($1)', [applicationId]);
      return result.rowCount === 1;
    });
  }

  listThreads(userId: string) {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<ThreadRow>(
        `select t.application_id, t.writable, json_build_object('id', t.job_id, 'title', t.title) as job,
                json_build_object('id', t.other_id, 'first_name', u.first_name, 'photo_path', u.photo_path) as other,
                case when m.id is not null then json_build_object(
                  'body', m.body, 'sender_id', m.sender_id, 'created_at', ${isoTime('m.created_at')}
                ) end as last_message
         from public.chat_threads() t
         left join public.users u on u.id = t.other_id
         left join lateral (
           select id, sender_id, body, created_at from public.messages
           where application_id = t.application_id order by created_at desc, id desc limit 1
         ) m on true
         where m.id is not null or (t.is_client and t.writable)
         order by coalesce(m.created_at, t.applied_at) desc, t.application_id desc
         limit $1`, [CHAT_THREADS_LIMIT],
      );
      return rows;
    });
  }

  listMessages(userId: string, applicationId: string, after?: string) {
    return this.db.asUser(userId, async (tx) => {
      const { rows: [thread] } = await tx.query<{ writable: boolean; other_id: string }>(
        'select writable, other_id from public.chat_thread($1)', [applicationId],
      );
      if (!thread) return null;
      const cursorId = after && isJobId(after) ? after : null;
      let afterTime = after ?? null;
      if (cursorId) {
        const { rows: [cursor] } = await tx.query<Pick<ChatMessage, 'created_at'>>(
          `select ${isoTime('created_at')} as created_at from public.messages where application_id = $1 and id = $2`,
          [applicationId, cursorId],
        );
        if (!cursor) return 'invalid_cursor' as const;
        afterTime = cursor.created_at;
      }
      // Use the send lock so a new message cannot land between reading the thread and clearing its notice.
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [applicationId]);
      const { rows: messages } = await tx.query<ChatMessage>(
        `select ${messageColumns} from public.messages where application_id = $1 and (
           $2::timestamptz is null or created_at > $2
           or ($3::uuid is not null and created_at = $2 and id > $3)
         ) order by created_at, id limit $4`, [applicationId, afterTime, cursorId, CHAT_MESSAGES_LIMIT],
      );
      await tx.query(
        `update public.notifications set read_at = now()
         where user_id = $1 and kind = 'message' and path = $2 and read_at is null`,
        [userId, `/chats/${applicationId}`],
      );
      return { messages, writable: thread.writable, other_id: thread.other_id };
    });
  }

  sendMessage(userId: string, applicationId: string, body: string, key: string) {
    const id = chatMessageId(userId, key);
    const notices: Notice[] = [];
    const sent = this.db.asUser(userId, async (tx) => {
      const { rows: [party] } = await tx.query<{ other_id: string }>(
        'select other_id from public.chat_thread($1)', [applicationId],
      );
      if (!party) return 'not_found' as const;
      const blocked = await isBlockedBetween(tx, userId, party.other_id);
      // Serialize sends per thread so a later cursor cannot overtake an uncommitted message.
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [applicationId]);
      // Keep status changes from racing a send between its writable check and INSERT.
      await tx.query('select id from public.applications where id = $1 for share', [applicationId]);
      const { rows: [thread] } = await tx.query<{ writable: boolean; other_id: string; title: string }>(
        'select writable, other_id, title from public.chat_thread($1)', [applicationId],
      );
      if (!thread) return 'not_found' as const;
      const replay = async () => {
        const { rows: [saved] } = await tx.query<ChatMessage & { application_id: string }>(
          `select ${messageColumns}, application_id from public.messages where id = $1 and sender_id = $2`, [id, userId],
        );
        if (!saved) return null;
        const { application_id, ...message } = saved;
        return application_id === applicationId && message.body === body ? message : 'idempotency_conflict' as const;
      };
      const earlier = await replay();
      if (earlier) return earlier;
      if (blocked) return 'blocked' as const;
      if (!thread.writable) return 'thread_closed' as const;

      const { rows: [message] } = await tx.query<ChatMessage>(
        `insert into public.messages (id, application_id, sender_id, body, created_at)
         values ($1, $2, $3, $4, greatest(clock_timestamp(), (
           select max(created_at) + interval '1 microsecond' from public.messages where application_id = $2
         ))) on conflict (id) do nothing returning ${messageColumns}`,
        [id, applicationId, userId, body],
      );
      if (message) {
        // Same transaction as the message. The unique index keeps one unread notification per thread.
        const notice: Notice = {
          userId: thread.other_id, kind: 'message', path: `/chats/${applicationId}`,
          params: { job_title: thread.title },
        };
        if (await insertNotice(tx, notice)) notices.push(notice);
      }
      return message ?? await replay() ?? 'idempotency_conflict' as const;
    });
    return sent.then(async (result) => {
      await emitNotices(this.onNotice, notices);
      return result;
    });
  }
}

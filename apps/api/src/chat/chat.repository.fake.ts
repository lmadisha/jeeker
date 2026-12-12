import { CHAT_MESSAGES_LIMIT, CHAT_THREADS_LIMIT, type ChatMessage } from '@jeeker/shared';

import type { InMemoryBlockRepository } from '../blocks/block.repository.fake';
import type { UserRepository } from '../accounts/user.repository';
import type { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { isJobId } from '../jobs/job.input';
import { chatMessageId, type ChatRepository, type ThreadRow } from './chat.repository';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';

export class InMemoryChatRepository implements ChatRepository {
  private readonly messages = new Map<string, ChatMessage[]>();
  private readonly sent = new Map<string, { applicationId: string; message: ChatMessage }>();

  constructor(
    private readonly jobs: Pick<InMemoryJobRepository, 'jobs' | 'applications'>,
    private readonly users: Pick<UserRepository, 'findById'>,
    private readonly notifications?: Pick<InMemoryNotificationRepository, 'add' | 'markThreadRead'>,
    private readonly blocks?: Pick<InMemoryBlockRepository, 'isBlockedBetween'>,
  ) {}

  private thread(userId: string, applicationId: string) {
    const application = this.jobs.applications.find((row) => row.id === applicationId);
    if (!application) return null;
    const job = this.jobs.jobs.find((row) => row.id === application.job_id);
    if (!job || (job.client_id !== userId && application.worker_id !== userId)) return null;
    const isClient = job.client_id === userId;
    return {
      job: { id: job.id, title: job.title }, isClient,
      otherId: isClient ? application.worker_id : job.client_id,
      writable: application.status === 'pending' || application.status === 'hired',
    };
  }

  async findParty(userId: string, applicationId: string) {
    const actor = await this.users.findById(userId);
    return !!actor && !actor.suspended && !!this.thread(userId, applicationId);
  }

  async listThreads(userId: string): Promise<ThreadRow[]> {
    const actor = await this.users.findById(userId);
    if (!actor || actor.suspended) return [];
    const rows = [];
    for (const application of this.jobs.applications) {
      const id = application.id;
      if (!id) continue;
      const thread = this.thread(userId, id);
      const last = this.messages.get(id)?.at(-1);
      if (!thread || (!last && !(thread.isClient && thread.writable))) continue;
      rows.push({ id, thread, last, activity: last?.created_at ?? application.created_at ?? '' });
    }
    rows.sort((a, b) => b.activity.localeCompare(a.activity) || b.id.localeCompare(a.id));
    return Promise.all(rows.slice(0, CHAT_THREADS_LIMIT).map(async ({ id, thread, last }) => {
      const other = await this.users.findById(thread.otherId);
      return {
        application_id: id, job: thread.job, writable: thread.writable,
        other: { id: thread.otherId, first_name: other?.firstName ?? null, photo_path: other?.photoPath ?? null },
        last_message: last ? { body: last.body, sender_id: last.sender_id, created_at: last.created_at } : null,
      };
    }));
  }

  async listMessages(userId: string, applicationId: string, after?: string) {
    if (!await this.findParty(userId, applicationId)) return null;
    const thread = this.thread(userId, applicationId);
    if (!thread) return null;
    let messages = this.messages.get(applicationId) ?? [];
    if (after && isJobId(after)) {
      const index = messages.findIndex((message) => message.id === after);
      if (index < 0) return 'invalid_cursor' as const;
      messages = messages.slice(index + 1);
    } else if (after) {
      messages = messages.filter((message) => Date.parse(message.created_at) > Date.parse(after));
    }
    this.notifications?.markThreadRead(userId, `/chats/${applicationId}`);
    return { writable: thread.writable, messages: messages.slice(0, CHAT_MESSAGES_LIMIT), other_id: thread.otherId };
  }

  async sendMessage(userId: string, applicationId: string, body: string, key: string) {
    if (!await this.findParty(userId, applicationId)) return 'not_found' as const;
    const thread = this.thread(userId, applicationId);
    if (!thread) return 'not_found' as const;
    const id = chatMessageId(userId, key);
    const replay = this.sent.get(id);
    if (replay) return replay.applicationId === applicationId && replay.message.body === body
      ? replay.message : 'idempotency_conflict' as const;
    if (this.blocks?.isBlockedBetween(userId, thread.otherId)) return 'blocked' as const;
    if (!thread.writable) return 'thread_closed' as const;
    const messages = this.messages.get(applicationId) ?? [];
    const previous = messages.at(-1);
    const now = Math.max(Date.now(), previous ? Date.parse(previous.created_at) + 1 : 0);
    const message = { id, sender_id: userId, body, created_at: new Date(now).toISOString() };
    messages.push(message);
    this.messages.set(applicationId, messages);
    this.sent.set(id, { applicationId, message });
    await this.notifications?.add({
      userId: thread.otherId, kind: 'message', path: `/chats/${applicationId}`,
      params: { job_title: thread.job.title },
    });
    return message;
  }
}

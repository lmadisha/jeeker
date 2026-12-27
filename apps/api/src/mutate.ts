import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { REPLAY_MAX_ENTRIES, REPLAY_TTL_MS } from '@jeeker/shared';

import { readJson, sendError } from './http';

type Work<Result> = { run: () => Promise<Result> } | { field: string };

export const invalid = (response: ServerResponse, field: string) =>
  sendError(response, 422, 'validation_failed', 'Check the details and try again.', { field });

export function mutationKey(request: IncomingMessage) {
  const key = request.headers['idempotency-key'];
  return typeof key === 'string' && key.trim() && key.length <= 255 ? key : undefined;
}

export function createMutationReplay<Result>(
  isReplayable: (result: Result) => boolean,
  { now = Date.now, ttlMs = REPLAY_TTL_MS }: { now?: () => number; ttlMs?: number } = {},
) {
  type Entry = { fingerprint: string; operation: string; pending: Promise<Result> };
  const inFlight = new Map<string, Entry>();
  const completed = new Map<string, Entry & { expiresAt: number }>();

  function lookup(id: string) {
    const entry = completed.get(id);
    if (!entry) return inFlight.get(id);
    if (entry.expiresAt > now()) return entry;
    completed.delete(id);
  }

  function prune(instant: number) {
    for (const [id, entry] of completed) {
      if (entry.expiresAt > instant && completed.size + inFlight.size <= REPLAY_MAX_ENTRIES) break;
      completed.delete(id);
    }
  }

  async function mutate(
    request: IncomingMessage,
    response: ServerResponse,
    userId: string,
    operation: string,
    prepare: (body: unknown) => Work<Result>,
    send: (result: Result, replayed: boolean) => void | Promise<void>,
    options?: { body?: unknown; requireKey?: boolean },
  ) {
    const key = request.headers['idempotency-key'];
    const replayId = typeof key === 'string' && key ? `${userId}:${key}` : null;
    if (options?.requireKey && !replayId) return invalid(response, 'idempotency_key');
    const body = options && 'body' in options ? options.body : await readJson(request);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([operation, body ?? null]))
      .digest('hex');
    const earlier = replayId ? lookup(replayId) : undefined;
    if (earlier && earlier.fingerprint !== fingerprint) {
      return sendError(
        response,
        409,
        'idempotency_conflict',
        'This key was already used with a different request.',
      );
    }

    let pending = earlier?.pending;
    if (!pending) {
      const work = prepare(body);
      if ('field' in work) return invalid(response, work.field);
      pending = work.run();
      if (replayId) {
        inFlight.set(replayId, { fingerprint, operation, pending });
        prune(now());
      }
    }

    let result: Result;
    try {
      result = await pending;
    } catch (error) {
      if (replayId && !earlier) inFlight.delete(replayId);
      throw error;
    }
    const replayable = isReplayable(result);
    if (replayId && !earlier) {
      inFlight.delete(replayId);
      if (replayable) {
        const instant = now();
        completed.set(replayId, { fingerprint, operation, pending, expiresAt: instant + ttlMs });
        prune(instant);
      }
    }
    if (replayable && earlier) response.setHeader('Idempotency-Replayed', 'true');
    return send(result, earlier !== undefined);
  }

  return Object.assign(mutate, {
    has(request: IncomingMessage, userId: string, operation: string) {
      const key = mutationKey(request);
      return key !== undefined && lookup(`${userId}:${key}`)?.operation === operation;
    },
  });
}

import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { readJson, sendError } from './http';

type Work<Result> = { run: () => Promise<Result> } | { field: string };

export const invalid = (response: ServerResponse, field: string) =>
  sendError(response, 422, 'validation_failed', 'Check the details and try again.', { field });

export function mutationKey(request: IncomingMessage) {
  const key = request.headers['idempotency-key'];
  return typeof key === 'string' && key.trim() && key.length <= 255 ? key : undefined;
}

export function createMutationReplay<Result>(isReplayable: (result: Result) => boolean) {
  // In-flight and completed responses share the same per-user, per-process replay store.
  const replays = new Map<string, { fingerprint: string; operation: string; pending: Promise<Result> }>();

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
    const earlier = replayId ? replays.get(replayId) : undefined;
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
      if (replayId) replays.set(replayId, { fingerprint, operation, pending });
    }

    // Several callers may be awaiting the same promise. Only evict that promise.
    const forget = () => {
      if (replayId && replays.get(replayId)?.pending === pending) replays.delete(replayId);
    };
    let result: Result;
    try {
      result = await pending;
    } catch (error) {
      forget();
      throw error;
    }
    if (!isReplayable(result)) forget();
    else if (earlier) response.setHeader('Idempotency-Replayed', 'true');
    return send(result, earlier !== undefined);
  }

  return Object.assign(mutate, {
    has(request: IncomingMessage, userId: string, operation: string) {
      const key = mutationKey(request);
      return key !== undefined && replays.get(`${userId}:${key}`)?.operation === operation;
    },
  });
}

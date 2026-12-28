import { AI_REASON_MAX_CHARS, AI_REASON_TIMEOUT_MS, MAX_APPLICATION_NOTE_LENGTH } from '@jeeker/shared';

/** What the AI may see about a job. No name, phone, exact address, photo or ID data (rule 10, NFR-12). */
export interface AiJobFacts {
  id: string;
  category: string;
  title: string;
  price_cents: number;
  currency: string;
  /** Whole kilometres, in metres. */
  distance_m: number;
}

/**
 * What the AI may see about an applicant: an opaque application id and plain counts. No name,
 * photo, gender, age, phone, note text or ID data (rule 10, NFR-12).
 */
export interface AiApplicantFacts {
  /** The application id. */
  id: string;
  category: string;
  /** Whole kilometres, in metres. Null when unknown. */
  distance_m: number | null;
  /** Null for a worker with no ratings yet. */
  rating: number | null;
  jobs_completed: number;
  cancellations: number;
}

/**
 * What the AI may see to draft an application note (FR-25): the job's category and title and the
 * worker's own numbers for that category. No name, phone, address, photo, ID data or client info.
 */
export interface AiDraftFacts {
  category: string;
  title: string;
  jobs_completed: number;
  /** Null for a worker with no ratings yet. */
  rating: number | null;
}

export interface AiAdapter {
  /**
   * One short line per job id saying why the job suits the worker. It only explains: the
   * ranking is already decided. Any reply is untrusted text, so callers validate it.
   */
  jobReasons(input: { jobs: AiJobFacts[]; worker: { categories: string[] } }): Promise<Record<string, string>>;

  /** One short line per application id explaining the applicant's rank. It never reorders. */
  applicantReasons(input: { applicants: AiApplicantFacts[] }): Promise<Record<string, string>>;

  /** A first-person note the worker may edit before applying. Untrusted text, so callers validate it. */
  draftNote(input: AiDraftFacts): Promise<string>;
}

/** Runs `call` and rejects with `timeout` after AI_REASON_TIMEOUT_MS. */
async function withTimeout<T>(call: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      call(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), AI_REASON_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const failureKind = (error: unknown) => (error instanceof Error && error.message === 'timeout' ? 'timeout' : 'error');

/**
 * Runs one AI reason call with a timeout and keeps only the replies that are one trimmed line of
 * at most AI_REASON_MAX_CHARS. Never throws: on any failure it returns nothing, so callers use
 * their rules reasons. The log has the failure kind only, never a reply or a person.
 */
export async function guardedReasons(
  ids: string[],
  call: () => Promise<Record<string, unknown> | undefined>,
  label: string,
): Promise<Record<string, { source: 'ai'; text: string }>> {
  if (!ids.length) return {};
  try {
    const raw = await withTimeout(call);
    const reasons: Record<string, { source: 'ai'; text: string }> = {};
    for (const id of ids) {
      const reply = raw?.[id];
      const text = typeof reply === 'string' ? reply.trim() : '';
      if (text && text.length <= AI_REASON_MAX_CHARS && !/[\r\n\u2028\u2029]/.test(text))
        reasons[id] = { source: 'ai', text };
    }
    return reasons;
  } catch (error) {
    console.warn(`AI ${label} unavailable:`, failureKind(error));
    return {};
  }
}

/**
 * Runs the draft call with a timeout and returns the trimmed note, or null when the reply is
 * missing, blank or longer than MAX_APPLICATION_NOTE_LENGTH. Never throws; logs the failure kind only.
 */
export async function guardedNote(call: () => Promise<unknown>): Promise<string | null> {
  try {
    const reply = await withTimeout(call);
    const text = typeof reply === 'string' ? reply.trim() : '';
    return text && text.length <= MAX_APPLICATION_NOTE_LENGTH ? text : null;
  } catch (error) {
    console.warn('AI draft note unavailable:', failureKind(error));
    return null;
  }
}

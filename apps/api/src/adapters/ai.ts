import { AI_REASON_MAX_CHARS, AI_REASON_TIMEOUT_MS } from '@jeeker/shared';

/** What the AI may see about a job. No name, phone, exact address, photo or ID data (rule 10, NFR-12). */
export interface AiJobFacts {
  id: string;
  category: string;
  title: string;
  price_cents: number;
  currency: string;
  /** Already rounded to 100 m. */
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
  /** Rounded to 100 m. Null when unknown. */
  distance_m: number | null;
  /** Null for a worker with no ratings yet. */
  rating: number | null;
  jobs_completed: number;
  cancellations: number;
}

export interface AiAdapter {
  /**
   * One short line per job id saying why the job suits the worker. It only explains: the
   * ranking is already decided. Any reply is untrusted text, so callers validate it.
   */
  jobReasons(input: { jobs: AiJobFacts[]; worker: { categories: string[] } }): Promise<Record<string, string>>;

  /** One short line per application id explaining the applicant's rank. It never reorders. */
  applicantReasons(input: { applicants: AiApplicantFacts[] }): Promise<Record<string, string>>;
}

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
  let timer: NodeJS.Timeout | undefined;
  try {
    const raw = await Promise.race([
      call(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), AI_REASON_TIMEOUT_MS);
      }),
    ]);
    const reasons: Record<string, { source: 'ai'; text: string }> = {};
    for (const id of ids) {
      const reply = raw?.[id];
      const text = typeof reply === 'string' ? reply.trim() : '';
      if (text && text.length <= AI_REASON_MAX_CHARS && !/[\r\n\u2028\u2029]/.test(text))
        reasons[id] = { source: 'ai', text };
    }
    return reasons;
  } catch (error) {
    console.warn(`AI ${label} unavailable:`, error instanceof Error && error.message === 'timeout' ? 'timeout' : 'error');
    return {};
  } finally {
    clearTimeout(timer);
  }
}

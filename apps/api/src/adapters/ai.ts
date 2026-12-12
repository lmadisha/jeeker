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

export interface AiAdapter {
  /**
   * One short line per job id saying why the job suits the worker. It only explains: the
   * ranking is already decided. Any reply is untrusted text, so callers validate it.
   */
  jobReasons(input: { jobs: AiJobFacts[]; worker: { categories: string[] } }): Promise<Record<string, string>>;
}

import type { AiAdapter } from './ai';

type Input = Parameters<AiAdapter['jobReasons']>[0];

/** Deterministic reasons for tests and local development. Records what it was given. */
export class FakeAiAdapter implements AiAdapter {
  readonly calls: Input[] = [];

  async jobReasons(input: Input): Promise<Record<string, string>> {
    this.calls.push(input);
    return Object.fromEntries(input.jobs.map((job) => [job.id, `A good fit for your ${job.category} work`]));
  }
}

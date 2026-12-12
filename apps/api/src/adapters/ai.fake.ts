import type { AiAdapter, AiDraftFacts } from './ai';

type Input = Parameters<AiAdapter['jobReasons']>[0];
type ApplicantInput = Parameters<AiAdapter['applicantReasons']>[0];

/** Deterministic reasons for tests and local development. Records what it was given. */
export class FakeAiAdapter implements AiAdapter {
  readonly calls: Input[] = [];
  readonly applicantCalls: ApplicantInput[] = [];
  readonly draftCalls: AiDraftFacts[] = [];

  async jobReasons(input: Input): Promise<Record<string, string>> {
    this.calls.push(input);
    return Object.fromEntries(input.jobs.map((job) => [job.id, `A good fit for your ${job.category} work`]));
  }

  async applicantReasons(input: ApplicantInput): Promise<Record<string, string>> {
    this.applicantCalls.push(input);
    return Object.fromEntries(input.applicants.map((a) => [a.id, `Steady ${a.category} worker`]));
  }

  async draftNote(input: AiDraftFacts): Promise<string> {
    this.draftCalls.push(input);
    return `I would be glad to help with ${input.title}.`;
  }
}

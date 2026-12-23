> **Archived 2026-12-23. Replaced by [AGENTS.md](../../AGENTS.md) and [CLAUDE.md](../../CLAUDE.md).** It was written before the hooks and the `develop` branch existed.

# Agent workflow, skills and hook recommendations

13 November 2026. Shared operating rules are in [AGENTS.md](../../AGENTS.md); Claude imports them through [CLAUDE.md](../../CLAUDE.md). The evidence and limits behind this setup are in the [friction review](../engineering/friction-review-2026-11-13.md).

## Delivery workflow

For each substantial slice, identify the user-visible outcome, touched contracts, acceptance checks and delivery scope (local changes, commit, PR or release). Resume this record after compaction. Do not turn each follow-up into a new discovery project.

Start development with the existing [roadmap](development-roadmap.md): version the pack and add SQL CI, scaffold a compatible Expo shell, then integrate authenticated support and the posting/application/hire journey. Payment and AI integrations follow their unresolved decisions. Keep proposed functionality visibly separate from implemented functionality.

When Git is introduced, recommend protected `main` with short-lived branches and required CI. Introduce `develop` only if there is a real staging/release requirement; do not create both by habit. This is a recommendation, not an existing remote policy. Add ignores for dependencies, credentials, local transcripts and generated analysis output at repository setup. Preserve intentional design review deliverables.

Use a task-specific handoff only for multi-session work:

```text
Outcome and authorised delivery:
Current branch/revision (or not versioned):
Decisions and constraints:
Changed files:
Checks: command, result, revision/scope:
Unresolved items:
Next concrete action:
```

## Model roles and selection

Added 13 November 2026. These are **Jeeker workflow defaults**, not benchmark results or a requirement to launch a separate agent for every role. One agent can plan, implement and verify a small change. User-selected models and runtime restrictions take precedence. Confirm model availability before selection; do not silently substitute a different model or claim a switch that did not occur.

| Role | Claude Code preference | Codex preference | Expected result |
| --- | --- | --- | --- |
| Planner: bounded feature | Sonnet (`sonnet`) | GPT-6.1 Sol (`gpt-6.1-sol`), medium effort | Small implementation plan, contracts, acceptance checks and unresolved decisions |
| Architect / complex planner | Opus (`opus`) | GPT-6 Astra (`gpt-6-astra`), high effort | Tradeoffs and failure cases for cross-cutting design, permissions, payments or migrations |
| Implementer | Sonnet (`sonnet`) | GPT-6.1 Sol (`gpt-6.1-sol`), medium effort | Scoped working change, meaningful tests and updated contracts |
| Routine reviewer | Sonnet (`sonnet`) | GPT-6.1 Sol (`gpt-6.1-sol`), medium effort | Actionable findings against the actual diff, with evidence; no cosmetic rewrite campaign |
| High-risk independent reviewer | Opus (`opus`) | GPT-6 Astra (`gpt-6-astra`), high effort | Adversarial review of auth boundaries, capacity races, money and recovery; explicit unverified cases |
| Debugger | Sonnet first; Opus for difficult root causes | Sol medium first; Astra high for unresolved cross-layer failures | Reproduction, root cause, smallest fix and regression evidence |
| Research / discovery | Haiku for bounded extraction; Sonnet for synthesis | GPT-6 Luna (`gpt-6-luna`) for extraction; Sol for synthesis | Relevant sources and evidence, with unknowns distinguished from facts |
| Documentation / routine maintenance | Haiku for mechanical edits; Sonnet for contract changes | Luna for mechanical edits; Sol for contract changes | Accurate scoped edits and link checks |
| Visual review / design synthesis | Sonnet with visual tools; Opus for difficult product tradeoffs | GPT-6.1 Terra (`gpt-6.1-terra`) for visual review; Sol for implementation | Screenshot-grounded findings and compliance with DESIGN.md; actual device verification separately |
| Test execution / CI observation | Deterministic tools; existing agent summarises | Deterministic tools; existing agent summarises | Exit status, relevant failures and concise final evidence; no separate model just to poll |

The families and configuration mechanisms are documented by [Claude](https://code.claude.com/docs/en/model-config) and [OpenAI](https://learn.chatgpt.com/docs/models?surface=cli). Role assignments above are our project policy. They are alternatives within the tool being used, not instructions to run both providers on every task. Claude aliases can change their underlying versions; record the resolved model when comparing quality or usage. Codex effort values apply only when exposed by the selected runtime; do not assume Claude offers the same values.

### Selection and escalation

1. **Start with the least expensive suitable tier.** Mechanical, reversible edits use the focused tier; normal feature work uses the workhorse tier. Start high-risk architecture/review on the stronger tier rather than spending repeated attempts on an unsuitable model.
2. **Escalate on evidence.** After two materially different unsuccessful attempts, or when the task reveals cross-cutting uncertainty, summarise the reproduction, attempted fixes and remaining hypothesis before escalating. Missing credentials, unavailable tools or an undecided product requirement need resolution, not a bigger model.
3. **Keep review independent when justified.** For substantial high-risk changes, use a fresh reviewer context with the contract, diff and test results when delegation is authorised. A different model is optional; a fresh critical review matters more than vendor diversity. The reviewer does not silently rewrite implementation files.
4. **Step back down after the hard decision.** Once architecture or diagnosis is settled, give the implementer a short accepted plan and relevant evidence. Do not replay the full research history. Do not switch models for a tiny remaining edit if handoff costs outweigh the benefit.
5. **No automatic maximum effort.** Reserve higher effort for unresolved reasoning. Use default/low effort for focused extraction; medium for ordinary implementation; high for difficult design/review where supported. Max/ultra requires a concrete reason, not a standing default.
6. **Record what actually ran.** For delegated or model-switched work, add role, actual model/effort if exposed, scope and result to the handoff. If selection is unavailable, keep the available model and state the limitation when material. This table neither changes settings nor grants extra delegation authority.

Claude's optional `/model opusplan` uses Opus in plan mode and Sonnet in execution. It is a convenient complex-task pattern, not an automatic independent review stage. Codex users can choose an available model through their model selector; a document cannot switch the active parent session. For delegated work, use model overrides only when the runtime supports them and existing instructions permit them.

Do not create permanent planner/implementer/reviewer teams merely to follow this table. Evaluate completed-task quality, total usage and rework across comparable slices before changing these defaults. No model settings, custom agents or hooks were activated by this documentation change.

## Skills: small default set

Availability below was checked against this workspace and the current Codex session, not a fresh Claude installation. Do not equate availability with installation in both tools. Existing upstream links are in [development skills](development-skills.md); recheck compatibility before installation.

| Skill | Status | Trigger |
| --- | --- | --- |
| interview-script | Project `.agents/skills` | Worker/client research; reuse the script across interviews |
| prioritize-assumptions | Project `.agents/skills` | Resolve high-risk product assumptions before implementation |
| expo-design-system | Project `.agents/skills` | Shared web/native components and DESIGN.md tokens |
| impeccable | Available in this Codex session | One focused UI design or critique pass |
| supabase-postgres-best-practices | Available in this Codex session | SQL, index and database review; still test Jeeker's access rules |
| playwright-interactive | Available in this Codex session | Real browser journey verification once an app exists |
| quick-recap | Available locally | Concise completion status |
| graphify | Available locally | Explicit `/graphify` request; avoid automatic regeneration |
| Expo router/native UI/data fetching skills | Recommended at scaffolding | Pick the skill relevant to the current slice; verify upstream paths first |
| React Native testing skill | Recommended with interactive screens | Accessible interaction and network-recovery tests |
| AI evaluation/error-analysis skill | Defer until AI pilot | Grounding, invented credentials and first-time-worker visibility |

Choose one planning/execution workflow per task. Combining full Superpowers and Compound Engineering lifecycles can repeat discovery, plans and reviews. Use whichever the user invokes; apply extra specialist guidance only to a real gap. Do not install a payment-provider skill before choosing the provider.

Potential Jeeker-specific skills, only once repeated use justifies them: `jeeker-contract-check` (API/schema/state/permission consistency) and `jeeker-delivery` (verified branch, scoped checks, final PR evidence). They should wrap stable procedures, not duplicate the product pack. No new skills were installed by this change.

## Sub-agent policy

Use the main agent for simple work. For explicitly requested delegation, useful roles are a bounded researcher, a worker owning disjoint files, and an independent reviewer for a specified risk. Avoid permanent agent teams and default multi-reviewer pipelines. Start with at most two delegates for a substantial slice; this is a cost-control default, not a runtime limit.

Delegate packet: task; relevant paths and facts; write permissions; success checks; constraints; expected short result. The parent retains integration, authorisation checks and final evidence. Reuse an existing suitable agent rather than creating another to repeat the same investigation. A fresh reviewer must still receive enough context to understand the contract.

## Hooks: recommended, not activated

Prefer deterministic command hooks to model-powered hooks for mechanical checks. A hook must have a bounded runtime, small output, testable fixtures and a clear failure policy. Do not add broad auto-allow rules or security bypasses to reduce prompts. Hook feedback consumes context too. Consult the [official hook reference](https://code.claude.com/docs/en/hooks) before implementation.

| Hook or gate | Recommendation | Activation and safeguards |
| --- | --- | --- |
| Git pre-commit | First priority after repository setup: staged whitespace checks and secret scanning | Scan staged content, including new files; no model calls, auto-staging or whole-history dumps. Pin the scanner and allow reviewed false-positive exclusions. Mirror in CI because local hooks can be skipped. |
| CI change checks | SQL verification for SQL/verification changes; documentation link checks for docs | Run on isolated infrastructure. Add app type/lint/test commands only when defined. CI is the authoritative shared gate. |
| Claude SessionStart | Optional compact environment summary | Print only repository/branch/dirty state and missing prerequisites, including an explicit non-Git case. No network fetch, package install, document dump or secret values. Enable only if repeated environment mistakes persist. |
| Claude PostToolUse for Edit/Write | Defer formatter until app tooling exists | Format only supported changed files, quote paths, handle spaces, skip generated/binary files. Do not run the entire test suite after each edit. Tool coverage must include the actual editing tools used. |
| Claude PreToolUse | Optional advisory checks for a known recurring command mistake | Regex shell checks are not a security boundary. Test compound commands, quoted paths and legitimate overrides; use actual Git protection and permissions for enforcement. Avoid a blanket worktree commit ban. |
| Claude Stop | Defer | Avoid a blocking full-suite check every turn. If needed later, use a content/revision-aware check receipt, respect `stop_hook_active`, and prevent infinite continuation loops. |
| PreCompact / handoff | Prefer the task handoff first | A hook may save minimal mechanical state locally; do not copy transcripts, credentials or user records into the repository. Validate supported event behaviour in the installed version. |

No `.claude/settings.json`, global settings, hook scripts, permissions or external integrations were changed. These recommendations are deliberately reviewable before activation; the user asked for recommendations, not hook installation.

## Measuring improvement

For the next five comparable tasks, record completion quality alongside tool calls, repeated unchanged reads, output truncations, compactions, agent launches and user corrections. Use Claude's own usage/context reporting for actual tokens and cache behaviour. Compare similar scope and model settings. Do not infer token cost from JSONL file size or sum cumulative usage counters. Keep the system only as complex as measured failures justify.

## References

- [Claude memory and shared AGENTS.md import](https://code.claude.com/docs/en/memory): shared import avoids maintaining duplicate instruction bodies; confirm loading in the installed version.
- [Claude best practices](https://code.claude.com/docs/en/best-practices): concise context, verification and deliberate delegation.
- [Claude hooks reference](https://code.claude.com/docs/en/hooks): event-specific inputs, outputs and loop behaviour.

## Codex-specific audit

The [Codex history audit](../engineering/codex-friction-review-2026-11-13.md) adds per-response token accounting, polling and large-output evidence. Its [local scanner](../../scripts/audit-codex-history.py) is manual and read-only. Prioritise fewer empty polls, bounded procedural reads and environment preflight; do not equate cached inputs or encoded images with wasted tokens. These rules now live in AGENTS.md and are inherited by CLAUDE.md. No runtime hooks or global settings were changed.

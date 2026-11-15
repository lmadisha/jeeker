# Jeeker agent guide

Shared instructions for Codex, Claude Code and other coding agents. Keep this file concise; task-specific detail belongs in the linked documents. Current user instructions override project defaults.

## Context and authority

Jeeker is a social marketplace for mostly one-time work, with bounded recurring dates. Web, iOS and Android; all South African cities at launch; ZAR. Workers have reusable multi-category profiles. Accounts can be both worker and client; admins are separately provisioned.

Non-negotiable product rules:
- The client cap limits **workers hired per date**, not applications. Each hired worker has a separate booking.
- The client pays after completion confirmation. Add 15% to worker pay; do not deduct it from the worker. Collection and payout are separate events. Use integer minor units and server-side calculations.
- AI helps find jobs, draft applications and compare evidence. Humans confirm applications and hires. Never invent credentials, verification, escrow, guarantees or match scores.
- Keep exact addresses private until authorised booking access. Support and booking conversations have separate access boundaries. Admin UI visibility is not authorisation.
- Modern white/blue light mode and black/blue dark mode. DESIGN.md supersedes older warm/citrus exports. Open Way logo 01 is not recommended for adoption.

As of 13 November 2026, https://github.com/lmadisha/jeeker versions the documentation, design artifacts and SQL migrations. The repository integration branch is main; no application package exists. Recheck before assuming this remains true. Expo/TypeScript/Supabase are proposed, not installed. Auth method, payment provider, legal eligibility and final branding remain open.

## Read only what the task needs

| Task | Start here |
| --- | --- |
| Product or scope | PRODUCT.md, docs/product-requirements.md, docs/review.md |
| Engineering sequence | docs/plans/development-roadmap.md |
| API, permissions, retries | docs/api.md, docs/architecture.md |
| Database | database/README.md, affected migration and verification SQL |
| State transitions | docs/workflows.md, docs/pseudocode.md, docs/data-model.md |
| UI | DESIGN.md, docs/screen-list.md |
| Stitch | docs/design/stitch/generation-rules.md, manifest.json in that directory, docs/design/coverage.md |
| Logo | docs/design/logo/similarity-check-2026-11-12.md |
| Working practices, skills, hooks | docs/engineering/agent-workflow.md |

Treat the latest explicit user decision as authoritative. If docs disagree, identify the conflict and fix directly affected references; do not silently invent a decision. A proposed endpoint, mockup or SQL function does not prove a running app exists.

## Execution

1. Identify the requested outcome and existing authorisation. For work spanning sessions, resume the existing plan and unresolved items instead of restarting discovery.
2. Inspect relevant files and current state. Use targeted `rg` searches, bounded output and concurrent independent reads. Do not dump entire histories, generated exports or skill catalogs into context.
3. Make the smallest complete change. For multi-step implementation, record acceptance criteria and verification in the task plan. Simple edits need no new planning ritual.
4. Verify the changed behaviour and update affected contracts/docs. Re-run checks after relevant changes or failures, not repeatedly after an unchanged passing result.
5. Report outcome, evidence and remaining gaps. Distinguish local tests, browser checks, installed-device checks, CI and hosted behaviour.

Continue authorised work without repeated confirmation. Ask only for a missing consequential decision or required approval; explain the actual constraint. Read-only tasks make no writes, including tracking comments or memory updates. Never infer permission to merge, deploy, publish, contact others or mutate production from permission to implement.

## Keep context and waiting efficient

- Default discovery output to roughly 1,000–3,000 tokens. Search filenames/headings before reading sections. Load required skill instructions, but only relevant linked references. On truncation, narrow the query instead of repeating the same dump with a larger cap.
- Discover tool names first and fetch only needed schemas. For history analysis, aggregate locally and inspect selected excerpts; a single chat turn can contain a huge transcript.
- For known slow operations, prefer notifications or 10–30 second waits, increasing toward 60 seconds where supported. Avoid repeated one-second polls and unchanged status narration. Follow tool-specific requirements; finish explicitly requested watches rather than silently abandoning them.
- Before expensive checks, verify the workspace, dependencies, test prerequisites, hook constraints and intended diff base. Keep that state in the task handoff; recheck when it changes.
- Define the evidence needed for research, verify the strongest candidate early, and stop expanding once the scoped decision is supported. Name remaining uncertainty. For design batches, use the existing manifest and retry only missing/failed items.
- Do not treat cached input totals, transcript size, image bytes or tool-call counts as wasted tokens. Never cut essential security, payment or concurrency checks to meet a token target.

## Git and delivery

- First check whether this directory is a repository. Do not run Git commands repeatedly after discovering it is not, and do not initialise or select a remote as part of an unrelated task.
- Once versioned, inspect status, branch, remotes and local instructions. Preserve existing edits. Stage explicit task paths; inspect the staged diff for unrelated content and secrets.
- Use a short-lived `feat/`, `fix/` or `docs/` branch from the repository's verified integration branch. Do not assume Lifeguard's or MaidServSA's `develop` policy applies here. Do not change branches beneath another active task.
- Default to an ordinary branch. Use an isolated worktree when requested or necessary for concurrent writes; first check repository hooks, dependencies and migration behaviour. Never bypass hooks or transfer patches blindly between dirty checkouts.
- Commit/push/open PR when included in the user's delivery scope. Carry that scope through without asking again. A local-edit request does not automatically authorise publication. Merge, branch deletion and production release require their own authorisation.
- Never force-push shared branches, discard unrelated changes, or use `--no-verify` to hide a failure. Document an existing unrelated failure accurately.
- PR text describes the final implementation and actual checks. Update it when scope changes. Check CI after an authorised push; local success is not CI success.

## Verification available now

- SQL changes: `bash database/verify.sh`. Requires `initdb`, `pg_ctl`, `postgres` and `psql` on PATH; inspect the script first. It creates its own disposable local cluster. Never substitute a hosted database URL.
- Shell edits: `bash -n database/verify.sh` when that file changes.
- Documentation: verify affected relative links and consistency with source contracts. Use `git diff --check` only in a Git repository.
- There is no app lint/typecheck/build command yet. Discover scripts after scaffolding, then update this section. Do not claim app tests passed from SQL-only checks.

## Model selection

Follow the role table in docs/engineering/agent-workflow.md. Default to Sonnet / GPT-6.1 Sol for ordinary planning, implementation and review; Opus / GPT-6 Astra for complex architecture and high-risk review; Haiku / GPT-6 Luna for bounded extraction and mechanical edits. GPT-6.1 Terra is an option for visual review. These are provider alternatives, not a mandatory multi-model pipeline.

Use supported medium effort for normal coding and high effort for difficult reasoning; avoid maximum effort by default. Escalate after two distinct failed approaches or newly discovered complexity, with a compact evidence handoff. Missing access or unresolved requirements are not model problems. Honour the user's model choice and runtime constraints; record actual model/effort when switching or delegating, and never claim a switch from documentation alone. Model routing does not authorise extra sub-agents.

## Sub-agents and context

Use one agent by default. Delegate only when requested or a task-specific instruction explicitly calls for it, with a clear benefit. Give each delegate an outcome, owned paths, acceptance checks, relevant facts and a bounded response format. Do not pass full chat history when a small context packet suffices.

Keep writes disjoint; one owner integrates and verifies. Delegates do not commit, push or alter shared databases unless explicitly assigned. Use a focused independent reviewer for high-risk permissions, payments or concurrency changes when authorised; avoid automatic reviewer chains for minor edits. Return findings with file/line evidence, not full transcripts. Do not recursively delegate without a concrete need.

For a long task, maintain one task-specific handoff: objective, decisions, files changed, checks/results, unresolved issues, and next action. Never store credentials, user records or raw chat history there. Do not repeatedly re-read unchanged skills within a session. An unavailable skill is not a reason to invent its instructions.

## Skills and final status

Use relevant installed skills selectively; see docs/engineering/agent-workflow.md. Do not install a broad bundle to solve a narrow task.

- **graphify** (`~/.agents/skills/graphify/SKILL.md`): when the user types `/graphify`, load this skill before doing anything else. Do not run it automatically for routine changes.
- **quick-recap** (`~/.codex/skills/quick-recap/SKILL.md`): use for final status indicators. End with one concise line: green for complete, yellow naming pending work, red only for required user input. If unavailable in another environment, retain this convention without claiming to have loaded the skill.

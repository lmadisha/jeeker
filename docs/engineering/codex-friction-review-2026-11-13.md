# Codex history: friction and context-cost audit

13 November 2026. Extends the [Claude/history review](friction-review-2026-11-13.md) with direct Codex rollout analysis. Changes apply to Jeeker only; global settings, other repositories, automations and historical logs were not edited.

## Scope and method

Read available local active/archive rollout files dated October–November 2026 for Jeeker, Lifeguard and MaidServSA. Requested the latest 30 substantive top-level sessions; only 11 matching sessions with tool calls were found before the cutoff, plus two associated local child sessions. This is not an all-time account audit. Some histories/children may be absent locally.

Cutoff: `2026-11-12T22:40:41.736Z`, the raw timestamp of the user's audit request (13 November in South Africa). Excludes this audit so measurements do not grow while investigating. Files are selected by rollout filename date, not last modified time. Archived duplicates are deduplicated by session ID.

The machine-readable snapshot (local only; excluded from Git) and [read-only audit script](../../scripts/audit-codex-history.py) make the measurements reproducible. Run `python3 scripts/audit-codex-history.py` from the project; it prints aggregate metadata to stdout and never writes histories or makes network calls. No raw prompts, tool payloads, credentials or user records are included in the saved snapshot.

Usage totals sum `usage` from unique `token_usage_record.response_id` records matching each session's own thread ID. They do **not** sum cumulative thread/turn counters or also count `event_msg.token_count`. Child totals remain separate. Output tokens are reported as recorded; reasoning tokens are not added again. Missing usage records would mean incomplete coverage, not zero cost.

Text-output measures remove native image/audio blocks from structured outputs. Raw image/base64 length is not an image-token estimate. Exact repeated calls and polling candidates are diagnostic signals, not proof of waste. Calls within `functions.exec` are counted as one outer call, even if several tools run inside it. Truncation detection is a text-marker heuristic and can include quoted warnings.

## Where the recorded usage is concentrated

Top-level totals: **1,341 tool calls; 384 polling/wait candidates; 166 text outputs above 10,000 characters; 84 outputs containing truncation markers; five compaction records.** About **98% of accumulated input tokens were reported as cached**. These are repeated model-input totals across a session, not its unique context size, a bill, or avoidable tokens.

| Session (local ID prefix) | Input tokens | Cached input | Input less cached | Output tokens | Calls / polling candidates |
| --- | ---: | ---: | ---: | ---: | ---: |
| Jeeker `01a1c577` | 39,035,198 | 37,348,736 | 1,686,462 | 183,451 | 252 / 44 |
| WAHA/Lifeguard `01a1a17f` | 99,735,319 | 98,436,096 | 1,299,223 | 162,723 | 510 / 144 |
| Coastline prototype `01a1c083-be58` | 54,478,551 | 54,053,120 | 425,431 | 94,790 | 394 / 166 |
| MaidServSA chore cleanup `01a1bfad` | 3,265,878 | 3,095,552 | 170,326 | 11,974 | 42 / 13 |

Jeeker leads this sample in input less cached; WAHA leads accumulated input. This does not mean either task wasted the most money: scope, duration, models, cache pricing and necessary verification differ. No defensible exact waste percentage or monetary saving can be derived here.

## Ranked optimisation opportunities

### 1. Reduce empty polling and repeated status reasoning

Coastline had 166 polling candidates among 394 calls; WAHA had 144 among 510. Exact repeats included one-second `write_stdin` calls, sometimes five to eight repetitions. Jeeker also repeated one-second waits. Some waits are necessary; the avoidable part is waking the model repeatedly before a useful change.

**Apply:** use the relevant wait/status API with a sensible 10–30 second yield initially, increasing toward 60 seconds for known slow work where supported. Prefer completion notifications or delta status. Keep user updates meaningful; do not re-explain unchanged CI on each poll. Respect tool-specific wait requirements and continue an explicitly requested watch until its completion condition or a real blocker. Do not create an automation merely to finish the current task.

In “Ignore Graphify reports” (`01a1bfbe`), repeated commentary described the same pending dependency audit before a watch command eventually ended without a result. Prefer one compact status channel and report the final observed state precisely. Do not confuse waiting time with token usage.

### 2. Stop oversized procedural and search output at the source

WAHA's 46 large text outputs included concatenated planning references whose original output was reported at 12,303–22,455 tokens before truncation. Jeeker had 64 large text outputs. Broad reads and truncated bundles risk losing the exact instruction needed and prompting more retrieval.

**Apply:** discover filenames/headings first, then read the relevant sections. Load required skill instructions fully, but do not eagerly concatenate every linked reference. For tool discovery, print names and short descriptions first; retrieve schemas only for the chosen capabilities. For history audits, compute local aggregates and inspect selected evidence. Use a typical 1,000–3,000-token output budget for discovery; raise it deliberately for a specific necessary result. A token cap alone is insufficient if the useful portion gets cut off.

The audit's own `read_thread` response was unexpectedly large despite requesting one short page: a single turn contained the entire Graphify task. Subsequent investigation used bounded local summaries. Turn count does not reliably bound output size.

### 3. Fix setup and instruction contradictions before expensive execution

The Graphify task read a missing generated report, hit a failed replacement edit, and ran a changed-scope check in a worktree without dependencies. Its default comparison scope also pulled in unrelated changes. Source/tool evidence confirms the recovery required extra inspection, dependency setup and a corrected base.

**Apply:** one preflight for repository state, supported scripts, required binaries/dependencies, relevant hook behaviour and comparison base. Record the chosen base and workspace. Do not discover worktree restrictions only when committing. Preserve unrelated edits; isolation was justified in that task, so the optimisation is better preparation rather than banning worktrees.

Generated Graphify files also caused merge conflict friction according to the user's explicit request. Keep analysis outputs local by default and generate them only when requested; do not create a recurring whole-repository rebuild requirement for Jeeker.

### 4. Keep research bounded by the decision

Jeeker logo screening collected many possible matches before inspecting the strongest historical Quip image. Several searches added leads without resolving the actual adoption decision.

**Apply:** state the question and evidence needed; inspect the best candidate early. Stop expanding when the scoped decision is supported. Preserve limitations rather than implying exhaustive coverage. For design batches, reuse the current screen manifest and inspect failed/missing screens instead of regenerating the entire pack.

### 5. Scope delegation and session context

WAHA invoked `spawn_agent` ten times; Jeeker invoked it three times. Some available child histories are missing from this sample, so whole-team cost and duplication cannot be reconstructed. The observed counts alone do not establish over-delegation. Existing Jeeker defaults—one agent, explicit delegation, disjoint ownership and short packets—are appropriate; no blanket ban on useful parallel work is warranted.

Use a new task chat at a genuine independent scope change when the user wants one, with a compact handoff. Continue related work in its existing task. Avoid dumping old history into every delegate or repeatedly resending identical documents. Do not optimise away verification of payment, authorisation or concurrency merely to reduce calls.

## Applied changes and recommendations

Updated AGENTS.md with output budgets, polling discipline, preflight checks and evidence-based research stopping. The existing CLAUDE.md import shares these rules automatically. Updated the workflow guide to reference this audit and distinguish process savings from billed-token claims.

No new hook is needed to enforce frequent reminders: that would inject more context. First measure the new behaviour over five comparable tasks. If needed, add a deterministic **local** per-session metrics summariser after confirming the installed runtime's supported hooks; it should record counts only and never block tools or upload transcripts. Claude hook events are not automatically Codex-compatible. No hooks were installed.

Suggested targets (goals, not measured savings): no repeated one-second empty polling for known slow jobs; no accidental truncated discovery output; no failed verification caused by known missing prerequisites; a short evidence-bearing handoff when scope changes. Preserve completion quality and necessary checks as the primary measures.

## Validation

Synthetic fixtures passed for duplicate response IDs, foreign child-thread exclusion, cumulative-counter exclusion, cutoff enforcement and image/text separation. Changed Markdown links resolve. No application or database behaviour changed, so app/SQL suites were not run. Counts remain observational proxies; manual review is required before classifying a particular call as avoidable.

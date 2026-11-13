# Workflow friction review

13 November 2026. Scope: this Jeeker conversation and workspace, a bounded sample of local Claude Code histories, and current official Claude guidance. This is a qualitative investigation with tool-count evidence, not a billing audit.

## Evidence boundary

The Jeeker conversation supplies the decisions about worker capacity, client fees, roles, branding and documentation-first development. The workspace confirms a documentation/SQL phase, three project skill folders, and no `.git`, package manifest or Claude settings directory at inspection time.

A local Claude project-directory inventory contained no Jeeker-named project. The review sampled the three most recently modified top-level JSONL files in each matching Lifeguard, MaidServSA and Claude scratch project folder: 13 files total. Selection was by filesystem modification time, not a claim that these represent every recent conversation. Tool counts are observed invocations in those parent files, not full nested-agent activity or successful outcomes. Detailed repeat inspection focused on three MaidServSA sessions. No raw histories or personal records are copied into this project.

Evidence locators for local follow-up: under `~/.claude/projects/`, the `-Users-lmadisha-development-maidservsa-MaidServSA` directory contains sessions `71dc8f1c-527a-4de0-b8a6-c44080b0e849`, `c46d37ef-c16c-42c7-9879-1a83d85c514d` and `e334132f-262c-4658-bfb6-1ad331449269`. The phase-6 worktree directory contains `05f64284-3fd2-4c1c-9811-0fe6a851e57d`. These are local evidence IDs, not required project dependencies.

## Observations and changes

| Observed evidence | Interpretation and limits | Applied improvement |
| --- | --- | --- |
| Session `71dc8f1c…` invoked Bash 551 times, had one compact boundary, and read several planning reference files through identical commands twice. | Long execution and repeated procedural loading increase context pressure. Scope changed during the session, so not every repeat was unnecessary. | Load one workflow selectively; use a task handoff after compaction rather than replaying full discovery. |
| Session `e334132f…` read the same migration plan through Read five times, recorded 76 plan updates and one compact boundary. | Plan revision can justify rereads. The counts still identify a place to inspect changed sections and avoid ceremonial plan updates. | Re-read changed sections; keep one current decision record and update only meaningful progress. |
| Phase-6 session `05f64284…` invoked Agent 18 times and created seven task records. | Repeated implementation/review cycles may be justified; agent invocations are not necessarily unique agents. No measured token savings can be assigned to reducing them. | Main-agent default, bounded delegation packets and no automatic reviewer cascade. |
| Session `c46d37ef…` invoked 12 agents. The user later requested seeded data and Playwright results. | Demonstration requirements became explicit later; this does not prove the earlier implementation was wrong. | Define acceptance evidence at intake; distinguish source, SQL, browser and device verification. |
| User follow-ups in sampled sessions include “Commit and push”, “push and pr”, and “Update PR text”. | Some are newly granted authorisation, not needless prompts. They show delivery state must remain explicit across turns. | Record delivery scope and carry existing authorisation through; update PR descriptions to match final scope. |
| This Jeeker conversation repeatedly refined cap meaning, role types and palette; old Stitch artifacts remain. | Broad rereading or old exports can reintroduce superseded decisions. | Small invariant list plus task-specific document routing; DESIGN.md wins over old theme exports. |
| Earlier in this Jeeker conversation, `git diff --check` was attempted despite the folder not being a Git repository. | Concrete avoidable tool failure. | Check repository existence before Git-dependent workflow and stop repeating unavailable checks. |
| Logo screening expanded across many search leads before the decisive historical Quip image was inspected. | Search breadth was not the same as verified evidence; a stronger stopping criterion would have saved work. | For future investigations, verify the strongest candidate directly and stop when the scoped decision is supported; clearly name remaining uncertainty. |

The analysis itself also encountered truncated output when broad transcript summaries and source reads were batched. This reinforces the recommendation to summarise locally, bound output, and inspect selected evidence rather than dump history.

## What this setup optimises

The shared rules live once in AGENTS.md; CLAUDE.md imports them. Full product requirements, the historical audit and hook recommendations are loaded only when relevant. This reduces duplicated maintenance and unnecessary startup context. No numerical token reduction is claimed: transcript byte sizes and tool counts are not billed-token measurements.

The rules preserve autonomy for authorised work while separating implementation from publishing and production actions. They avoid importing unrelated deployment restrictions or branch structures from the user's other projects. Hooks remain recommendations so this documentation task cannot unexpectedly block future commands or start background tests.

## Remaining verification

Open a fresh Claude session in Jeeker and inspect `/memory` or `/context` to confirm the shared instructions load once. This was not tested by launching another Claude session. Hook execution, custom agent definitions and skill installation were not performed. The present change contains documentation only; existing SQL behaviour was not changed or retested.

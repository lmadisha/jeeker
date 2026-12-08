@AGENTS.md

# Claude Code

<!-- Keep this file and AGENTS.md under 200 lines combined. Anything that only
     matters for one part of the code goes in .claude/rules/, and any
     multi-step procedure goes in a skill. -->

## Context and token rules

- One task per session. Run `/clear` before starting an unrelated task.
- Read one doc from the docs index, not several. Never read all of `docs/`.
- Use plan mode for anything touching money, permissions or migrations.
- Delegate codebase searches to the `Explore` sub-agent so the results stay out of this context.
- Search with a specific pattern and path. Do not read whole directories.
- Never read lockfiles, build output, `node_modules` or generated types.
- While iterating, run the single test file you are working on. Run the full suite once at the end.
- When output is long (test logs, build logs), show only the failing part.
- Do not restate a doc back to the user. Link to it by path.
- If the same correction is given twice, add it to `AGENTS.md` or a rule file so it is not needed a third time.

## Sub-agents

| Name | Use it for | Model |
| --- | --- | --- |
| `Explore` | Finding files and understanding code before a change. Read-only | haiku |
| `test-writer` | Writing tests from the acceptance steps, before implementation | sonnet |
| `money-permissions-reviewer` | Reviewing any change to payments, the ledger, refunds or permission checks. Read-only | sonnet |
| `db-reviewer` | Reviewing migrations and row-level security policies. Read-only | sonnet |

Run `money-permissions-reviewer` or `db-reviewer` before opening a pull request that touches their area.

## Path-scoped rules

Rules in `.claude/rules/` load only when matching files are read:

- `api.md` for `apps/api/**`
- `mobile.md` for `apps/mobile/**`
- `web.md` for `apps/web/**`
- `db.md` for `database/**`

## Git workflow

Same as lifeguard-app. Full rules in `AGENTS.md` (issue, Backlog, `<type>/<issue>-<slug>` branch from `develop`, PR into `develop`, hand-close on merge).

- Before opening a PR, walk the changed flow yourself and attach the evidence (Playwright or browser-pane screenshots for web, simulator screenshots for mobile, request and response output for API-only work). Rules in `AGENTS.md`, Walk-through evidence. When a subagent builds the change, the reviewer runs the walk-through.

- Branches: `develop` (all PRs land here) -> `staging` -> `main` (production). Never commit or push to `main`, `master`, `staging` or `develop`. `.githooks/` enforces it. Never use `--no-verify`.
- Every push to `main` makes a `vX.Y.Z` tag. Before a promotion PR into `main`, bump `VERSION` and `package.json` and write the `RELEASES.md` entry (plain-language part and technical part).
- Never add Claude as co-author of a commit.
- Run `git branch --show-current` before each commit batch.
- Before committing, load `.claude/skills/document-maintainer/SKILL.md`.
- After every merge, run `/graphify . --update`. `graphify-out/` is git-ignored.

## Hooks in force

Configured in `.claude/settings.json`. They run whether or not these instructions are followed.

- Edits to `.env` files, the lockfile, `.git/`, the generated schema file and already-merged migrations are blocked.
- Force pushes, pushes to `main`, commits on `main`, hard resets, dropping a database and any command aimed at a non-local database are blocked.
- Edited files are formatted with Prettier.
- After a compaction, the key rules and the current branch are put back into context.
- When a turn ends with TypeScript files changed, types are checked and failures are sent back.

## Skills

- Use the engineering skills for code review, debugging, test strategy and deploy checks when they apply.
- Project skills live in `.claude/skills/`. Use `new-endpoint`, `new-migration` and `new-screen` when adding one of those.
- Use `document-maintainer` at the end of every task that changes something, before the commit.

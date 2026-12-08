---
name: document-maintainer
description: Keeps Jeeker's docs in sync with reality. Load at the end of any task that implemented, changed, added or removed something, or made or reversed a decision, before committing. Also load when asked "are the docs up to date", "update the docs" or "record this decision".
---

# Document maintainer

Docs drift the moment code moves. Run this checklist before every commit. Docs ship in the same commit as the change.

## Checklist

| Did the change... | Update |
| --- | --- |
| user-visible or release-worthy change | `RELEASES.md` `[Unreleased]`: one plain-language line under What's new, one technical line under Technical changes |
| anything at all | `CHANGELOG.md` under `## [Unreleased]`: Added / Changed / Fixed / Removed / Noted, naming files |
| add, move or delete a file or folder | `docs/file-structure.md` and `docs/repo-map.md` |
| change an endpoint or error code | `docs/api.md` |
| change who may do what | `docs/permissions.md` and the matrix in `packages/shared` |
| change the schema or a policy | `docs/database.md`, `docs/database-structure.md` |
| change hiring, payment, payout, dispute, review or matching logic | `docs/pseudocode.md` |
| change refunds or cancellation | `docs/cancellation-policy.md` |
| change a screen or its copy | `docs/screens.md` |
| change colours, type or spacing | `docs/design.md` |
| touch a requirement or its priority | `docs/requirements.md`. Never renumber IDs |
| change sprint scope | `docs/roadmap.md` |
| make or reverse any decision | `docs/decisions.md`: one dated row with the reason |
| change cost, scope, risk, process, or the way the app is built | also `docs/business-decisions.md`: had, have, why, cost, open. Newest first |
| add an env var | `.env.example` |
| change how to run, test or build | `AGENTS.md` Commands block and `README.md` |
| change a never-broken rule or the git workflow | `AGENTS.md`, and the matching section of `CLAUDE.md` |
| prepare a promotion into `main` (a release) | bump `VERSION` and `package.json`, and turn `RELEASES.md` `[Unreleased]` into `[X.Y.Z] - date` with a plain-language "What's new" and a "Technical changes" part |
| add a doc file | the table in `docs/README.md` |

## Rules

- Append, do not rewrite history. `business-decisions.md` and `CHANGELOG.md` are records. A reversed decision gets a new entry that points back, not a deletion.
- Date every claim: "As of 2026-11-15", not "currently".
- Numbers carry units and a source.
- Say what was rejected and why. It will be suggested again.
- Open items name an owner and the default in force.
- One doc says it, the others link. No duplicated text.
- If two docs disagree, stop and ask. Do not pick one.

## Sweep (before a sprint ends)

```bash
# every tracked source file should appear in file-structure.md
git ls-files | grep -vE 'lock|\.gitkeep' | while read f; do
  grep -q "$(basename "$f")" docs/file-structure.md || echo "UNDOCUMENTED: $f"
done
# Unreleased should be empty right after a release
sed -n '/## \[Unreleased\]/,/^## /p' CHANGELOG.md
```

## Output

One line per doc touched, or one line saying none needed and why.

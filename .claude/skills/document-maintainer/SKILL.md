---
name: document-maintainer
description: Keeps Jeeker's docs in sync with reality. Load at the end of any task that implemented, changed, added or removed something, or made or reversed a decision, before committing. Also load when asked "are the docs up to date", "update the docs" or "record this decision".
---

# Document maintainer

Docs drift the moment code moves. Run this checklist before every commit. Docs ship in the same commit as the change. What changed and why goes in the pull request and its commit message, not in a document.

## Checklist

| Did the change... | Update |
| --- | --- |
| change what a user sees or can do: a screen, field, text, message, limit or fixed bug | `RELEASES.md` `[Unreleased]`: one plain-language line under What's new |
| add an app, a package or another top-level folder (not a folder inside one), or change who may import what | `docs/repo-map.md` |
| change an endpoint or error code | `docs/api.md` |
| change who may do what | `docs/permissions.md` and the matrix in `packages/shared` |
| change the schema or a policy | `docs/database.md`, `docs/database-structure.md` |
| change hiring, payment, payout, dispute, review or matching logic | `docs/pseudocode.md` |
| change refunds or cancellation | `docs/cancellation-policy.md` |
| change a screen or its copy | `docs/screens.md` |
| change colours, type or spacing | `docs/design.md` |
| touch a requirement or its priority | `docs/requirements.md`. Never renumber IDs |
| change sprint scope | `docs/roadmap.md` |
| make or change any decision | `docs/decisions.md`: change the line of that rule, or add one under its topic, with the reason and the issue |
| raise or answer an open question | the Open table in `docs/decisions.md`, no other document |
| add an env var | `.env.example` |
| change how to run, test or build | `AGENTS.md` Commands block and `README.md` |
| change a never-broken rule or the git workflow | `AGENTS.md`, and the matching section of `CLAUDE.md` |
| prepare a promotion into `main` (a release) | the steps in `AGENTS.md`, Releases |
| add a doc file | the table in `docs/README.md` |

## Rules

- One rule, one line. When a rule changes, change its line and do not keep the old text: Git and the pull request have it.
- Do not list the files of a change in a document. The code and the pull request show them.
- Date every claim: "As of 2026-11-15", not "currently".
- Numbers carry units and a source.
- Say what was rejected and why. It will be suggested again.
- An open question names the rule that holds until it is answered.
- One doc says it, the others link. No duplicated text.
- If two docs disagree, stop and ask. Do not pick one.

## Output

One line per doc touched, or one line saying none needed and why.

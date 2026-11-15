# Business decisions

Decisions that change cost, scope, risk, process, or who the app answers to,
including how the app is built. Narrative, newest first. `decisions.md` is the
one-line log; this file is the story you would show a founder or investor.

Format per entry: had → have → why → cost or saving → open.

---

## 2026-11-15 — Adopt the lifeguard-app git workflow

**Had:** one branch per task cut from `main`, no issue tracking rule, no hooks.
**Have:** every task has a GitHub issue in Backlog. Work branches come from `develop`, PRs go into `develop`, and `develop` is promoted to `main` by PR. Git hooks block direct commits and pushes to both.
**Why:** one workflow across the founder's projects, and an audit trail from issue to PR. Protected branches keep `main` releasable.
**Cost:** a `develop` branch to maintain and a promotion PR per release. **Saved:** fewer broken releases.
**Open:** `develop` branch does not exist yet on origin. Branch protection on GitHub is not enabled.

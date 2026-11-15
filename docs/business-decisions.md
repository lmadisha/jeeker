# Business decisions

Decisions that change cost, scope, risk, process, or who the app answers to,
including how the app is built. Narrative, newest first. `decisions.md` is the
one-line log; this file is the story you would show a founder or investor.

Format per entry: had → have → why → cost or saving → open.

---

## 2026-11-15 — Staging, production and versioned releases

**Had:** `develop` and `main` only. A hotfix could go straight to `main`. No record of what shipped.
**Have:** `develop` is where every PR lands, then `staging` (pre-production), then `main` (production), each by promotion PR. Nothing is committed or pushed directly to any of them, hotfixes included. Every push to `main` gets a `vX.Y.Z` tag and an entry in `RELEASES.md`, written once for users in plain language and once for developers.
**Why:** a change is proven in `develop` and `staging` before users see it, and non-technical people can see what changed in each version.
**Cost:** a `staging` branch and environment to run, one extra promotion PR per release, and release notes to write each time. **Saved:** fewer untested changes in production, no surprise releases.
**Open:** `staging` does not exist on origin yet, GitHub branch protection is off, and the hooks can be bypassed with `--no-verify`. Someone must own writing the plain-language notes.

## 2026-11-15 — Adopt the lifeguard-app git workflow

**Had:** one branch per task cut from `main`, no issue tracking rule, no hooks.
**Have:** every task has a GitHub issue in Backlog. Work branches come from `develop`, PRs go into `develop`, and `develop` is promoted to `main` by PR. Git hooks block direct commits and pushes to both.
**Why:** one workflow across the founder's projects, and an audit trail from issue to PR. Protected branches keep `main` releasable.
**Cost:** a `develop` branch to maintain and a promotion PR per release. **Saved:** fewer broken releases.
**Open:** superseded in part by the entry above (staging and tags). `develop` now exists on origin.

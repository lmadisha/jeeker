# Business decisions

Decisions that change cost, scope, risk, process, or who the app answers to,
including how the app is built. Narrative, newest first. `decisions.md` is the
one-line log; this file is the story you would show a founder or investor.

Format per entry: had → have → why → cost or saving → open.

---

## 2026-11-18 — Logo animations for loading and error pages

**Had:** a still logo only. Nothing defined what users see while the app starts or on a web error page.
**Have:** a loading animation, where the j's dot winks and the magnifier searches the j, as reference videos in `docs/brand/` for issue #168. A web error logo, `docs/brand/logo-error.svg`, where the dot becomes a red X and the mark melts. Both use the existing mark and colour tokens.
**Why:** the founder wanted the brand to have some character at the two moments users wait or hit a dead end.
**Rejected:** "search comes up empty" as the error logo. The magnifier searches, finds an X and drops. The founder kept the melt.
**Process exception:** this work is committed to the design v2 branch (issue #166) instead of a new branch from `develop`, because `develop` does not have the brand files yet.
**Cost:** the loading screen still has to be rebuilt in code for mobile and web (issue #168). The error logo is a single file, about 6 KB.
**Open:** the error logo is checked in Chrome only as of 2026-11-18, not yet in Safari or Firefox. Owner: founder. Default in force: use it as is.

---

## 2026-11-15 — One token set, no status badges, controls drawn by Jeeker

**Had:** two design documents with different tokens. `docs/design.md` (14 Nov) used ultramarine `#2B3BF5`, Bricolage Grotesque and pill buttons. `DESIGN.md` (15 Nov, from the PR #1 foundation) used `#2563EB`, Plus Jakarta Sans with DM Sans and 12px buttons. `packages/design-tokens` was empty. Status was shown as coloured badges, and nothing said whether form controls were custom or native.
**Have:** one token file, `packages/design-tokens/src/tokens.ts`, with a contrast check beside it. Colour, type and shape follow `docs/design.md`; role names and accessibility rules follow `DESIGN.md`. Status is plain text. Every form control, including the date and time picker, is drawn by Jeeker on top of a real input. Web has a three-column layout. A live component sheet and 99 page designs are on the design canvas as of 2026-11-17: every first-release screen on mobile and on web (41 each, plus the Completed tab of both My bookings screens), the nine admin console screens, and the two later-release screens (Job alerts and Rehire) on both; three mobile pages are also in Stitch. Links in `docs/design/coverage.md`.
**Why:** the founder asked for a social-app feel (X, Instagram, LinkedIn, Indeed), no gradients, no status badges, nothing that looks like a template, and controls that do not fall back to device defaults. Two token sets would have meant two looks.
**Rejected:** `DESIGN.md`'s palette and fonts (generic); a date-picker library (looks different per platform and cannot be themed to the tokens on React Native and web alike).
**Cost:** custom controls are more build and test work than native ones, most of it in the date picker, select and slider, on two platforms. They must be tested with a screen reader and a keyboard. **Saved:** one look across Android, iOS and web, and no restyling later.
**Open:** the designs have not been tested on an entry-level Android phone. Bricolage Grotesque's coverage for languages after English is unchecked. Stitch generation timed out for most screens on 15 Nov, so only Welcome, Confirm hire and For you (mobile) were checked there. Owner: founder. Default in force: the canvas designs are the reference.

---

## 2026-11-15 — Adopt the lifeguard-app git workflow

**Had:** one branch per task cut from `main`, no issue tracking rule, no hooks.
**Have:** every task has a GitHub issue in Backlog. Work branches come from `develop`, PRs go into `develop`, and `develop` is promoted to `main` by PR. Git hooks block direct commits and pushes to both.
**Why:** one workflow across the founder's projects, and an audit trail from issue to PR. Protected branches keep `main` releasable.
**Cost:** a `develop` branch to maintain and a promotion PR per release. **Saved:** fewer broken releases.
**Open:** `develop` branch does not exist yet on origin. Branch protection on GitHub is not enabled.

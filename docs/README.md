# Docs

The Markdown files in this folder are the source of truth for the product docs. The Claude
Doc "Jeeker: product and technical docs" is an older copy and can be out of date.

| File | Status |
| --- | --- |
| `decisions.md` | Here |
| `design.md` | Here |
| [`design/coverage.md`](design/coverage.md#design-v2-15-november-2026) | The current screen designs and what was checked (Design v2) |
| `repo-map.md` | Here |
| `database-structure.md` | Here |
| `features.md` | Here |
| `brand/` | Here. Logo files |
| `requirements.md` | Here |
| `job-list-performance.md` | [3G benchmark and Android floor-device checks](job-list-performance.md) |
| `security-review.md` | [Sprint 11 security review (#158)](security-review.md) |
| `api.md` | Here |
| `permissions.md` | Here |
| `database.md` | Here. Made vendor-neutral |
| `pseudocode.md` | Here |
| `cancellation-policy.md` | Here |
| `screens.md` | Here |
| `five-states-audit.md` | Five-state coverage by screen and platform (#152) |
| `roadmap.md` | Here |
| [`launch.md`](launch.md) | Preparing beta, store submission or launch |
| `environments.md` | Here. Test environment setup and secret names |
| [Event email plan](plans/2026-12-18-1200-feat-email-outbox-plan.md) and [walk-through evidence](evidence/310/walkthrough.json) | #310 event mappings, delivery and masked local verification |

What a change did and why is in its pull request. What users notice is in [`RELEASES.md`](../RELEASES.md).

## Archive

These documents describe an earlier plan. Do not rely on them. Each one opens with a line that names its replacement.

| Archived document | Read this instead |
| --- | --- |
| [Cancellations and refunds](archive/cancellations-and-refunds.md) and its [Word copy](archive/Jeeker-cancellation-and-refund-policy.docx) | [`cancellation-policy.md`](cancellation-policy.md) |
| [Product requirements](archive/product-requirements.md) | [`requirements.md`](requirements.md) |
| [Architecture](archive/architecture.md) | [`decisions.md`](decisions.md) and [`repo-map.md`](repo-map.md) |
| [UML workflows](archive/workflows.md) | [`pseudocode.md`](pseudocode.md) |
| [Data model](archive/data-model.md) | [`database.md`](database.md) |
| [Review decisions and validation](archive/review.md) | [`decisions.md`](decisions.md) and [`launch.md`](launch.md) |
| [Screen list](archive/screen-list.md) | [`screens.md`](screens.md) |
| [Development roadmap](archive/development-roadmap.md) | [`roadmap.md`](roadmap.md) |
| [Development skills](archive/development-skills.md) | [`CLAUDE.md`](../CLAUDE.md#skills) |
| [Agent workflow, skills and hooks](archive/agent-workflow.md) | [`AGENTS.md`](../AGENTS.md) and [`CLAUDE.md`](../CLAUDE.md) |

## History

These are records of past work, not rules.

| Document | What it records |
| --- | --- |
| [Competitive analysis](competitive-analysis.md) | Nine marketplaces compared, 10 November 2026 |
| [First design review](design/review-notes.md) | The first screens and their [gallery](design/review.html), 11 November 2026 |
| [Workflow friction review](engineering/friction-review-2026-11-13.md) and its [Codex part](engineering/codex-friction-review-2026-11-13.md) | How the coding agents worked, 13 November 2026 |
| [First API draft](api-foundation.md) and [first pseudocode](pseudocode-foundation.md) | Replaced where they disagree with `api.md` and `pseudocode.md` |
| [App navigation plan](plans/2026-12-25-2119-feat-app-navigation-plan.md) | How the menu of both apps (#361) was planned, 25 December 2026. The rules are in [`screens.md`](screens.md#menu-361) |
| [Changelog](archive/changelog.md) | Changes until 25 December 2026. Later ones are in their pull requests |
| [Decisions log](archive/decisions-log.md) | Every decision with its date until 25 December 2026. The rules that hold today are in [`decisions.md`](decisions.md) |
| [Business decisions](archive/business-decisions.md) | The story behind decisions until 25 December 2026. Later ones are in [`decisions.md`](decisions.md) |

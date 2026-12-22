# Jeeker · Product and system design

**Draft for review · 10 November 2026**
Jeeker means Job + Seeker. The responsive website and mobile apps launch across all South African cities. International expansion follows.

A worker builds one profile that shows what they can do. A client posts a paid opportunity, reviews applicants through those profiles, hires up to a chosen number of workers per date, and pays after the work is complete. An admin answers queries from clients and workers and can view marketplace records across accounts. The first release centres on one-time work and also supports a small set of recurring dates.

| Read in order | What you can review |
| --- | --- |
| [1. Product requirements](docs/product-requirements.md) | Audience, core experience and phased requirements, including R19–R23 from the competitive review |
| [2. Architecture and tech stack](docs/architecture.md) | Platform proposal, responsibilities, interfaces, privacy and operational boundaries |
| [3. UML diagrams](docs/workflows.md) | Who acts when, how a booking changes state and when each party sees payment progress |
| [4. Entity relationship diagram](docs/data-model.md) | How accounts, portfolios, postings, dates, applications, bookings and payments relate |
| [5. Workflow pseudocode](docs/pseudocode.md) | How the design handles duplicate taps, competing selections and delayed payment events |
| [6. Review decisions and validation](docs/review.md) | What needs a product decision and how to check the design before launch |
| [7. Cancellation and refund policy](docs/cancellations-and-refunds.md) | Member-facing draft, South African legal questions and [editable Word copy](docs/Jeeker-cancellation-and-refund-policy.docx) |
| [8. Database schema](database/README.md) | Executable PostgreSQL migration, integrity rules and local verification |
| [9. Competitive analysis](docs/competitive-analysis.md) | Nine marketplace comparisons, recommended launch features and pilot measures |
| [10. Development skills](docs/development-skills.md) | Verified GitHub skills, when to use them and project-scoped installation commands |
| [11. Development roadmap](docs/plans/development-roadmap.md) | Readiness gaps, research, first engineering tickets and pilot release criteria |
| [12. API reference](docs/api.md) | Proposed endpoints, role and ownership permissions, payloads, errors, retries, payment webhooks and implementation gaps |
| [13. Screen list](docs/screen-list.md) | Screen names and descriptions for shared, worker, client and admin experiences, plus hosted and later screens |
| [14. Visual design review](docs/design/review.html) | Stitch designs, mobile/web variants, screen feedback and exportable review notes; see [review guidance](docs/design/review-notes.md) and [coverage](docs/design/coverage.md) |

The visual direction is defined in [DESIGN.md](DESIGN.md): a modern white-and-blue light theme and black-and-blue dark theme, with shared tokens and component rules. Earlier Stitch exports are layout explorations and predate this palette update.

The requirements distinguish the original brief from proposed first-release decisions. Diagrams include both viewable SVGs and editable PlantUML sources. This pack describes a proposed system.

Run the [job-list performance check](docs/job-list-performance.md) with a production web build and the local synthetic API fixture.

## Working with coding agents

[AGENTS.md](AGENTS.md) defines shared project context, workflow, Git rules and verification. [CLAUDE.md](CLAUDE.md) imports it for Claude Code. See [skills and hook recommendations](docs/engineering/agent-workflow.md) and the [history-based friction review](docs/engineering/friction-review-2026-11-13.md). [CLAUDE.md](CLAUDE.md#hooks-in-force) lists the hooks in force.

Preview the transactional emails with `pnpm --filter api email:preview`. Open
`apps/api/.email-preview/index.html` to see the synthetic examples.

# Decisions

The record of what has been decided. Check here before inventing a business rule.
If the answer is not here, ask. Add a line, with the date and the reason, when you decide something new.

## Decided

| Date | Decision | Reason |
| --- | --- | --- |
| 2026-11 | Product name: Jeeker (Job + Seeker) | Chosen by the founder |
| 2026-11 | Launch in all South African cities, then expand abroad | Founder's plan |
| 2026-11 | Mostly one-time jobs. Recurring jobs are supported but secondary | Founder's plan |
| 2026-11 | Profiles replace CVs. A worker may offer several categories | The main difference from competitors |
| 2026-11 | The client pays at hire. The money is held and the worker is paid when the job is done | Protects both sides |
| 2026-11 | Fee is 15% of the job price, paid by the client on top. The worker receives the full price | Founder's decision |
| 2026-11 | The client sets a cap on the number of applicants per job | Founder's decision |
| 2026-11 | AI suggests; a person confirms every application, hire and rejection | Trust and legal safety |
| 2026-11 | Applicants are shown as a swipe view or a compact list | Founder's decision |
| 2026-11 | Cancellation rules follow the draft in the cancellation policy, pending legal review | A lawyer will review before launch |
| 2026-11 | Logo: direction 7, two profile cards under a magnifying glass, lowercase wordmark | Chosen by the founder |
| 2026-11 | Slogan "Seek. Job. Work." Work in progress | Not final |
| 2026-11 | Database is plain PostgreSQL with PostGIS, portable across AWS and GCP. Not Supabase | Avoid vendor lock-in |
| 2026-11 | Web and mobile release together. `apps/web` exists from the start | Founder's plan |
| 2026-11 | Monorepo with pnpm workspaces | One place for shared types and the permission matrix |
| 2026-11 | Work in two-week sprints, 0 to 12, with a walking skeleton first | See docs/roadmap.md |
| 2026-11 | Git workflow matches lifeguard-app: issue, Backlog, branch from `develop`, PR into `develop`, hooks block `main` and `develop` | One workflow across projects. See business-decisions.md |
| 2026-11 | `document-maintainer` skill, `CHANGELOG.md` and `docs/business-decisions.md` keep docs current | Docs ship in the same commit as the change |
| 2026-11 | Branches: `develop` (all PRs) -> `staging` -> `main` (production). No direct commits or pushes to any of them, no hotfix shortcut | Every change is integrated and tested in `develop` first. See business-decisions.md |
| 2026-11 | Every push to `main` creates a `vX.Y.Z` tag and a `RELEASES.md` entry for developers and non-technical readers | Users and the team can see what shipped, and when |

## Open

| Question | Notes |
| --- | --- |
| Payment provider | Not chosen. Candidates: TradeSafe escrow with Ozow for pay-in, or Paystack. Get written confirmation that funds can be held for several days before choosing |
| Web framework | Next.js is assumed |
| Sign-in, storage, push, realtime and AI providers | Not chosen. Each sits behind an adapter |
| When ID verification is required | The permission matrix requires it before posting or applying. FR-02 says before a first hire or payout |
| Which admin levels exist at launch | Four are designed. Founders may start as super admin only |
| Whether support staff may read chats | Or only moderators and above |
| Auto-release window after a job is marked done | 48 hours is proposed |
| Launch category list | Names in the seed migration are placeholders |
| Slogan | Work in progress |
| Small-size logo version | The current mark needs a simpler form below about 24px |

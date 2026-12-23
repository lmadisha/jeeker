# Jeeker: roadmap

The first release is planned as 13 two-week sprints, from setup to launch. The order is firm, but the dates are not until the team has measured its own pace.

## Approach

Scrum runs the build, and five other methods each cover one thing Scrum does not.

| Method | Used for | In practice |
| --- | --- | --- |
| Scrum | The rhythm of the build | Two-week sprints, each with one goal a user could see |
| Walking skeleton | The order of work | The thinnest version of the whole loop is built first, from sign-up to payout, then thickened |
| Vertical slices | The shape of each task | A task cuts through screen, API and database together, so every sprint ends with something that works end to end |
| MoSCoW | Scope | The Must, Should and Could priorities already set in `docs/requirements.md` decide what is in the first release |
| Now, Next, Later | Anything beyond the first release | Later work is ordered but not dated, because dates that far out are guesses |
| Kanban | Bugs and admin work after launch | A simple board with a limit on work in progress, since support work does not fit into sprints |

The walking skeleton matters most for Jeeker. The payment flow is the riskiest part of the product, so it is proven in sprint 3 and not discovered in sprint 10.

## Phases

Six phases across 13 sprints. A timeline chart of them is in the Claude Doc, which can be out of date.

Three milestones mark the plan. After sprint 4 the loop from posting a job to payout works in test mode. After sprint 9 every Must requirement is built. Sprint 12 ends with the launch.

## Sprint plan

Each sprint has one goal written as something a person can do in the app. By the end of sprint 4 the whole loop works in test mode.

| Sprint | Goal | Main work | Screens |
| --- | --- | --- | --- |
| 0 | The team can build, test and ship | Repositories, automated checks, test and live environments, database schema, design tokens in code, and a payment test that proves money can be held and released | None |
| 1 | A person can sign up and choose a role | Phone sign-in, basic details, user types, `GET /v1/me` and the permission check | S-01 to S-05 |
| 2 | A client can post a job, and a worker can find it and apply | Jobs, applications, browsing by distance, a first job list and job detail | C-01, C-02, W-02, W-04, W-05 |
| 3 | A client can hire and pay in test mode | Applicant list, hire, checkout, the provider's signed message, the ledger | C-03, C-04 as a list, C-06, C-07 |
| 4 | A worker can finish a job and be paid in test mode | Booking detail, mark done, confirm, payout, automatic release, the scheduled tasks | S-11, W-07, W-08, C-08, C-09 |
| 5 | A profile can win a job on its own | Offerings per category, photos and clips with compression, the public profile, rule-based ranking | S-10, W-01, W-09 to W-11 |
| 6 | A client can swipe, shortlist and chat | Swipe view with undo, shortlist, chat, notifications and push | C-04 swipe, C-05, S-07 to S-09 |
| 7 | Either side can cancel, dispute or review | Cancellation rules and quote, refunds, disputes, two-way reviews | S-12 to S-14, W-06 |
| 8 | Only verified people can transact | ID verification, certificates, user levels, report and block, the first admin queues | S-06, S-15, W-12, A-01 to A-04 |
| 9 | Admins can run the service | Disputes, reports, users, categories, audit log, the daily payment check, payout accounts and earnings | A-05 to A-09, W-13, W-14, C-10 |
| 10 | The AI explains itself | One-line reasons, drafted notes, the fallback when the AI is down, fairness checks | W-01, W-05, C-04 |
| 11 | The app holds up on a cheap phone and a weak signal | Offline queue, speed on entry-level Android, the five states on every screen, dark mode, accessibility, security and access-rule tests | All, plus S-16 and S-17 |
| 12 | Invited users complete real jobs | Closed beta with real payments, fixes, legal sign-off, store submission and launch | None new |

Ranking arrives in sprint 5 as plain scoring, and the language model is added in sprint 10. The differentiator is therefore in the product early, without waiting on the riskiest AI work.

## Working agreement

Scrum needs three roles and five regular meetings. On a small team one person can hold two roles, but the product owner must be one named person.

| Role | Responsibility |
| --- | --- |
| Product owner | Owns the backlog and its order, and accepts or rejects finished work. One person, with the final say on scope |
| Scrum master | Runs the meetings and removes whatever is blocking the team |
| Developers | Build, test and ship the sprint goal, and estimate their own work |

| Meeting | When | Time limit | Result |
| --- | --- | --- | --- |
| Sprint planning | First day of the sprint | 2 hours | A sprint goal and the tasks that deliver it |
| Daily check-in | Every working day | 15 minutes | Each person says what they did, what is next and what is in the way |
| Sprint review | Last day of the sprint | 1 hour | The working app is shown on a real phone, and the product owner accepts or rejects each item |
| Retrospective | After the review | 45 minutes | One thing to keep, one to change, and one action for the next sprint |
| Backlog refinement | Middle of the sprint | 1 hour | The next sprint's tasks are small and clear enough to start |

**A task is ready to start when**

- [ ] It names the screen, the endpoint and the requirement it serves.
- [ ] Its acceptance test is written as steps a person could follow.
- [ ] It is small enough to finish in three days or less.

**A task is done when**

- [ ] Another person has reviewed the code.
- [ ] Automated tests pass, including a test of the permission and the access rule it touches.
- [ ] It works on an entry-level Android phone, in light and dark mode.
- [ ] Loading, empty, offline and error states are in place.
- [ ] Anything that moves money is covered by a test in the payment provider's test mode.
- [ ] The matching file in `docs/` is updated if the behaviour changed.
- [ ] The product owner has seen it working and accepted it.

The definition of done is the part teams skip under pressure. Unfinished work that is counted as done is how a sprint plan stops meaning anything.

## After launch

Work beyond the first release is ordered but not dated. It moves up only when what you learn from real users supports it.

| Horizon | Work | Why it waits |
| --- | --- | --- |
| Now | The 13 sprints above | This is the first release |
| Next | Job alerts, rehiring a past worker, rescheduling a booking, hiring several workers on one job | All are "Should" requirements. The core loop works without them |
| Next | An iPhone release | The code is shared, but store review, testing and push setup are a project of their own |
| Later | Instant booking for verified workers | It removes the client's choice, so it needs trust data first |
| Later | An ID verification provider in place of manual review | Worth the cost only once volume is too high to check by hand |
| Later | More South African languages | The text is already kept in language files, so this is translation work |
| Later | Other countries | Each one needs its own payment provider, law review and currency |

After launch, bugs and admin work run on a Kanban board beside the sprints, with no more than three items in progress at once.

## Before sprint 1

Six things must be settled before sprint 1 starts. The first two can change the design, so do them first.

- [ ] The payment provider confirms in writing that money can be held at hire and released days later.
- [ ] The lawyer's review of the cancellation policy, worker classification and holding client money.
- [ ] The open decisions in `docs/requirements.md` and `docs/permissions.md`, above all when ID verification is required.
- [ ] The screen map and wireframes for the three key screens: S-10, W-01 and C-04.
- [ ] The launch list of categories, with what each one requires.
- [ ] Who holds each Scrum role, and how many hours a week each person can give.

**Assumptions behind this plan**

| Assumption | If it is wrong |
| --- | --- |
| Each sprint goal fits in two weeks for your team | The order holds but the end date moves. This is likely for a part-time team |
| The app is Android only at launch | An iPhone release adds store review, testing and push setup |
| ID documents are checked by hand | A verification provider adds integration work to sprint 8 |
| One payment provider, in rand only | A second provider or currency adds work to sprints 3 and 4 |

Do not promise a launch date yet. After sprint 2 you will know how much the team finishes in a sprint, and the remaining sprints can be dated from that.

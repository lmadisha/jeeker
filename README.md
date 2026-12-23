# Jeeker

Jeeker (Job + Seeker) is a marketplace on web and mobile. Clients post one-time jobs, and young workers win them on the strength of their profile. The launch area is every city in South Africa.

A worker's profile is their application, so they need no CV. One profile can offer several kinds of work. The client reviews the applicants and hires. Jeeker recommends jobs to workers and ranks applicants for clients, but a person confirms every application, hire and rejection. No AI provider has been chosen yet, so these suggestions come from fixed rules.

As of 23 December 2026, Jeeker has not launched and live payments are switched off. [docs/launch.md](docs/launch.md) lists what is left to do.

## How the money works

1. **The client pays at hire.** They pay the job price plus a 15% Jeeker fee. For a R1,000 job, that is R1,150.
2. **The money is held until the job is done.** TradeSafe is the chosen escrow provider.
3. **The worker is paid when the job is done.** The worker marks the job done, the client confirms, and the worker gets the full R1,000.

If the client does not respond, the payment is released to the worker after a set time. If either side raises a dispute, the money stays held until an admin decides.

If someone cancels, the [cancellation and refund policy](docs/cancellation-policy.md) says who gets what. It is a draft for legal review.

## Install, run and test

You need Node.js 22, pnpm, Docker and dbmate. The commands, including the tests, are in [AGENTS.md](AGENTS.md#commands-assumed-pnpm-workspaces-dbmate).

1. Install the packages.
2. Start the local database and apply the migrations. [database/README.md](database/README.md) has the steps.
3. Start the API, then the web or mobile app. [docs/environments.md](docs/environments.md#local-and-ci) lists the local settings.

## Where the documents are

| To find out | Read |
| --- | --- |
| What has been decided, and what is still open | [docs/decisions.md](docs/decisions.md) |
| What the first version must do | [docs/requirements.md](docs/requirements.md) |
| What happens when someone cancels, and the questions for the lawyer | [docs/cancellation-policy.md](docs/cancellation-policy.md) |
| What each screen does | [docs/screens.md](docs/screens.md) |
| How the beta works, and how to report a problem | [docs/launch.md](docs/launch.md) |
| Where code belongs | [docs/repo-map.md](docs/repo-map.md) |
| Everything else | [docs/README.md](docs/README.md) |

Before you change anything, read [AGENTS.md](AGENTS.md). It has the rules, the branch and pull request steps, and the checks, for people and coding agents. [CLAUDE.md](CLAUDE.md#hooks-in-force) lists the hooks that run in Claude Code.

Do not rely on the documents in [docs/archive](docs/archive/). They describe an earlier plan, including an old cancellation policy that no longer applies.

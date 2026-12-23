# Database

Plain SQL for PostgreSQL 15 or newer with PostGIS. Runs on AWS RDS or Aurora,
Google Cloud SQL or AlloyDB, or the container below. Full guide:
`docs/database-structure.md`.

```bash
cp .env.example .env
docker compose up -d --build db  # start PostgreSQL with PostGIS and pg_cron
DBMATE_NO_DUMP_SCHEMA=true dbmate up
dbmate dump -- --extension='postgis*' --extension=fuzzystrmatch
pnpm test:db        # run the pgTAP tests
```

`dbmate new <verb>_<object>` creates a migration. Never edit `schema/schema.sql`
or a merged migration. Install dbmate with `brew install dbmate`.

For an existing development volume, after rebuilding, apply the idempotent
role bootstrap as the local database admin with
`psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/roles/roles.sql`
before applying #99. The volume is retained. [Hosted setup](../docs/environments.md#scheduled-booking-release)

## Earlier schema draft (replaced)

`001_jeeker.sql`, `002_roles_and_support.sql` and `verify.sh` predate the dbmate layout above and target Supabase Auth, which conflicts with the plain-PostgreSQL rule in `AGENTS.md`. `migrations/` and [docs/database.md](../docs/database.md) replaced them. Do not build on them.

The notes below describe that draft as written. Its payment and cancellation rules no longer apply: see the [live cancellation policy](../docs/cancellation-policy.md).


[001_jeeker.sql](001_jeeker.sql) creates the first Jeeker schema in a single transaction. It targets PostgreSQL with Supabase Auth. The only external table dependency is `auth.users(id uuid)`. Run it once against an empty Jeeker schema through a trusted migration owner. The standalone verification script creates a disposable local cluster. It has no hosted dependencies.

Apply [002_roles_and_support.sql](002_roles_and_support.sql) next with the same trusted owner. This migration requires the Supabase authenticated database role and auth.uid() function. Existing reports and attributions are retained. No existing account automatically becomes an admin.

### Support permissions

Provision an existing account through a trusted staff operation that inserts its ID into `jeeker.admins`. Delete that membership to revoke it. The signed-in app role has no access to this table. Historical replies and resolutions remain attributable to the original account after revocation.

The separate `jeeker_support` schema contains the following interfaces. Pass a verified user session when wiring these into the API. Keep the underlying `jeeker` schema private.

| Interface | Access |
| --- | --- |
| queries, replies | Reporters read their own threads. Admins read every thread. |
| open_query, reply | Clients and workers may open general questions. The reporter or an admin may reply while the query is open. |
| resolve | A current admin supplies the outcome. The database records identity and time and prevents a second resolution. |
| members, jobs, applicants, booking_payments, refunds | Read-only operational views across all accounts for admins. Member sessions without admin membership see zero rows. Provider references, private addresses and payment credentials are excluded. |

### Records and ownership

| Tables | Purpose |
| --- | --- |
| accounts, clients, workers, admins | Authentication identity, independent role memberships, display name and worker profile. Country and city are stored independently. ZA and ZAR are launch defaults. City entry accepts any South African city. The API should normalise spelling and validate the launch country. |
| categories, worker_categories, portfolio_items | Searchable categories, a many-to-many membership table and owner-managed work samples. Removing a membership preserves past applications. |
| postings, meeting_details, occurrences | Published terms and private arrival instructions. A cap of three on a weekly posting allows three workers on each date. A closing date can stop intake while existing bookings complete. |
| applications, bookings, booking_transitions | One application per worker per date, one booking per selected application and an actor-attributed timeline. Applications carry approved text and a reversible shortlist decision. Swipe and list share these rows. |
| payout_accounts, payments, payment_attempts, provider_events | Provider beneficiary, logical collection, attempts and deduplicated external events. Scope provider references to the deployment. Use a separate database for sandbox and production. |
| issue_reports, issue_replies, refunds, command_receipts | Private complaints, resolutions, work and fee refunds, and request idempotency. A refund and its report belong to the same booking. |

### Financial and capacity rules

All money uses integer minor units. The booking stores the percentage in basis points. At launch 1,500 basis points is 15%. Compute the fee on each worker's pay and round half up to the nearest cent. At R1,000 per worker and a cap of three, show R3,000 of worker pay, R450 in client fees and a maximum of R3,450 for that date. Each completed booking can be settled on its own.

The booking insert locks and increments the date's occupied count in one conditional update. Cancelling a booking releases one place. Completion keeps the place consumed. The unique application key prevents the same worker being hired twice on the same date. Existing published terms are immutable. Refund reservations count pending and confirmed amounts against each component of the original collection. A definitive failure releases the reservation for a new attempt.

### Service contract for the next implementation stage

See the [API reference](../docs/api.md) for the proposed HTTP endpoints and permission rules, including the mapping to these migrations and the additional records required for later slices.

The base tables are private. The support migration grants the authenticated database role access to its scoped interfaces. HTTP routing, verified session forwarding and application screens are the next integration steps. Create least-privilege server roles and scoped commands before connecting the website or apps. The migration owner must remain separate from application credentials.

- Derive the actor from the verified session and check roles, resource ownership, eligibility, valid schedule, policy acceptance and published terms. Validate that the caller can read each projected field. Support authorisation belongs to the separately provisioned admin role.
- Never grant direct writes to counters, fee snapshots, payout outcomes or refund balances. Keep financial and booking records append-preserving. For state changes, lock the date then the booking or application, validate the actor and time, and write the transition and receipt in the same transaction.
- Closing intake preserves existing bookings. Before releasing reserved places through cancellation, notify affected parties and process each booking separately. Permit fee-free self-service cancellation before work starts. Resolve later cases through support.
- Verify provider signatures and authoritative totals, beneficiary and references. Link checkout to a payout-ready worker. Any partial pre-collection settlement requires evidence, a resolved issue and an agreed amount. Reconcile refunds and chargebacks with the provider, including recovery after payout. Chargeback accounting and provider-specific payout recovery are later migrations once the provider is selected.
- Worker AI suggestions are transient. Only a confirmed application statement or a client’s explicit review decision becomes durable. No model receives write credentials.

### Verify locally

With PostgreSQL binaries on PATH, run `./database/verify.sh` from the project root as a non-root user. It creates its own data directory and private socket, supplies a minimal local Auth identity table and removes the cluster at exit. [Fixtures and assertions](verify.sql) cover multiple categories, fee arithmetic, cancellation, payment timing and refund limits. [Permission checks](verify_roles.sql) exercise the scoped support views and commands with client, worker, admin and revoked-admin identities. Two independent sessions then compete for the last place. This verifies the migration on PostgreSQL. Supabase authentication, API authorisation and a live payment provider require integration tests when those layers exist.

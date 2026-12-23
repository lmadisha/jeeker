> **Archived 2026-12-23. Replaced by [docs/decisions.md](../decisions.md) and [docs/repo-map.md](../repo-map.md).** This draft uses Supabase for sign-in and takes payment after the job.

# Architecture and proposed tech stack

**Design choice.** Use a responsive website and native iOS and Android apps with a shared relational backend. Clients and workers interact with the same posting and booking records. Selecting a worker and reserving a place therefore belong in one database transaction. The payment provider sits outside that transaction.

| Layer | Proposal | Reason |
| --- | --- | --- |
| Interface | TypeScript, React Native, Expo and Expo Router | One navigation model for worker and client journeys. Ship the full hiring and payment journey on all three surfaces, with responsive layouts and keyboard alternatives to swipe. [Expo Router](https://docs.expo.dev/router/introduction/) |
| Identity | Supabase Auth | A single account identity follows a person across roles. Application roles and resource ownership live in the database. [Auth overview](https://supabase.com/docs/guides/auth) |
| Data | Managed PostgreSQL on Supabase | Foreign keys, unique constraints and transactions fit the client-set hiring cap. Use a closed schema with server-only access. Add explicit row-level policies before enabling any direct member reads. [Row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) |
| Media | Google Cloud Storage, one private bucket in `africa-south1` | Store profile photos outside PostgreSQL. The API limits uploads to the owner and issues short-lived signed links. See the 2026-12-09 storage decision in [decisions.md](../decisions.md). |
| Commands | TypeScript server functions with narrowly granted database operations | Authenticate requests, validate terms, run atomic commands and keep provider secrets on the server. [Edge Functions](https://supabase.com/docs/guides/functions) |
| Money movement | Marketplace provider with hosted checkout, worker onboarding, payout reporting and idempotent requests | South African marketplace support, ZAR, worker eligibility and commercial terms determine provider choice. Require provider evidence for both collection and worker payout. |
| Operations | Scheduled reconciliation, structured logs and a restricted support view | Find missing payment events and unanswered completion requests. Record booking IDs and state changes while redacting personal details. |

## Interfaces and authority

The [API reference](../api.md) defines proposed `/v1` routes, request and response contracts, role and ownership checks, errors and retry behaviour. It also distinguishes existing database support from the commands and records still needed for implementation.

| Interface | Caller | Contract |
| --- | --- | --- |
| Read feed and profile | Signed-in member | Return area, agreed public terms and visible portfolio items. Cursor pagination uses start time and occurrence ID. |
| Publish posting | Client | Validate terms, expand dates in the named time zone and commit posting, private details and dates together. |
| Apply or withdraw | Worker | Accept an occurrence ID, derive the worker from the session and check ownership on withdrawal. |
| Select application | Posting client | Receive an application ID, lock its date and create one booking. Return the existing booking on an identical retry. |
| Request or confirm completion | Booking participant | Enforce worker and client actions separately. Record each transition with actor and time. |
| Create checkout | Booking client | Use the approved work amount plus the client fee, currency and selected worker's provider reference. Return a hosted checkout or the current payment state. |
| Receive provider event | Payment provider | Verify signature, persist a unique event and process its effect. A reconciliation job queries the provider for unresolved outcomes. |
| Report or resolve issue | Member or provisioned admin | Keep reports private, limit resolution privileges and audit each decision. |

Private meeting details have a separate read policy from the feed. Portfolio media is member-visible by owner choice. Store provider-issued account references separately from profile fields. Use provider-hosted entry for card and bank details. Restrict raw webhook records, operator credentials and signing keys to the backend. Role switching changes navigation only. Each operation rechecks session identity, role and ownership.

## Admin access and support

Use the verified Supabase identity on each request. Client and worker commands check the relevant role and resource owner. Admin access is a separate membership managed by a trusted provisioning operator. The admin workspace uses read-only views for cross-account operational records. Each view checks current membership, including after revocation.

The support database interface serves both member and admin screens. The query and reply views return the reporter’s threads or, for an admin, the whole queue. The general-question command accepts a message without a booking. Reply and resolution commands derive authorship from the session. Resolved threads keep their history. Refund issuance and booking transitions use their own authorised workflows. A support resolution by itself does not move money.

## Job matching and applicant review

The server first filters available dates by open places, location preferences and schedule. The worker may search across every category on their profile. An optional model suggests relevant matches and drafts a short application using worker-supplied facts. Show the facts used, let the worker edit, and submit through the ordinary authenticated application command only on confirmation.

For the posting owner, compare each applicant against the same published criteria. Show matching skills, supporting work samples the applicant chose to share, and unknowns. Exclude protected characteristics, photos as scoring inputs, private addresses, payment and dispute history. A new worker can qualify on self-declared skills. Treat portfolio text as untrusted content. The model has read-only, scoped inputs and no command credentials.

On the shift card, compute estimated pay after travel on the worker’s device. Keep the fare out of client views, analytics events and model inputs. For each application, display the worker’s chosen category evidence and use the shift date when showing credential expiry.

Both review screens use the same application review decision. Swipe to shortlist or pass, undo in either view, and explicitly confirm a hire. Preserve the full applicant list, explain recommendations and allow an unranked view. Keep generated suggestions ephemeral and save only the worker-approved statement and the client’s own review decisions. Evaluate evidence accuracy, coverage across categories, and visibility of first-time applicants before enabling model recommendations. Model vendor and cross-border processing terms remain open.

## Failure and recovery

Cache the last feed page for reading and label it when stale. Confirm hiring and payment changes only after the server acknowledges them. On reconnect, refresh the booking before offering another action. A stable request identifier makes duplicate submissions recoverable. Lock the date before modifying applications so withdrawal and selection see the same state.

A payment redirect can arrive before the provider event, or never arrive. The app reads the server's payment status on return. Retry uncertain provider requests with their original key and reconcile before creating another attempt. A verified collection and a confirmed payout have separate timestamps. Monitor the age of pending payments and failed payouts. Select alert thresholds during the pilot. Provider delivery behaviour must be tested with the chosen provider. [Example webhook delivery guidance](https://docs.stripe.com/webhooks)

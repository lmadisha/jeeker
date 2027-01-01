# Jeeker: permission matrix

What a person may do in Jeeker depends on three things: their type, their level and whether the record is theirs.

## User types and levels

There are three user types. App users climb three levels, and admins hold one of four.

| Type   | Who                                  | How they get it                                                            |
| ------ | ------------------------------------ | -------------------------------------------------------------------------- |
| Client | Posts jobs and hires                 | Chosen at sign-up, or added later in settings                              |
| Worker | Offers services and applies for jobs | Chosen at sign-up, or added later in settings                              |
| Admin  | Your team                            | Granted by a super admin. An admin account is separate from an app account |

One account can be both client and worker. Its permissions are the two sets combined.

Permissions are the same on web and mobile. The matrix has no platform column and the API does not check which app is calling. Only admin accounts are tied to a platform, because the admin console is web only.

**App user levels**

| Level | Name         | How it is reached                              | What it unlocks                                     |
| ----- | ------------ | ---------------------------------------------- | --------------------------------------------------- |
| 0     | Visitor      | Not signed in                                  | The welcome screen and the policies                 |
| 1     | Registered   | Phone or email confirmed and basic details given | Browsing, building a profile and AI recommendations |
| 2     | Verified     | ID document approved by an admin               | Posting jobs, applying, hiring, chat and bookings   |
| 3     | Payout-ready | Workers only: a payout account is registered   | Receiving payouts                                   |

**Admin levels**

| Level       | What they do                                                                             |
| ----------- | ---------------------------------------------------------------------------------------- |
| Support     | Looks up users and cases. Decides nothing                                                |
| Moderator   | Decides on ID documents, certificates, jobs and reports, and suspends accounts           |
| Finance     | Resolves disputes and sees the money trail                                               |
| Super admin | Everything, plus categories, admin levels and the audit log                              |

A level is never typed in by anyone. Level 2 follows from `id_verified`, level 3 from a stored payout token, and the admin level is one field on the user.

## App permission matrix

Level 2 gates actions that involve another person or money. Reporting a user or job is available as soon as an active account signs in.

**Yes** means allowed. **Own** means allowed only on the user's own records, or on bookings they are part of. **No** means refused. Visitors can use the public sign-in routes through
`auth.sign_in`.

| Permission          | What it allows                               | Client L1 | Client L2 | Worker L1 | Worker L2 | Worker L3 |
| ------------------- | -------------------------------------------- | --------- | --------- | --------- | --------- | --------- |
| `account.manage`    | Edit own profile, profile photo, email and settings, request account deletion, manage own devices, and add or remove Google sign-in (#165) | Own       | Own       | Own       | Own       | Own       |
| `account.phone` | Request a PIN and verify a phone on the account | Own | Own | Own | Own | Own |
| `account.verify_id` | Submit an ID document                        | Yes       | Yes       | Yes       | Yes       | Yes       |
| `roles.switch`      | Add or drop the client or worker type        | Yes       | Yes       | Yes       | Yes       | Yes       |
| `reports.create` | Report a user or job | Yes | Yes | Yes | Yes | Yes |
| `support.requests.create` | Send a support request | Own | Own | Own | Own | Own |
| `support.requests.read` | Read the caller's own support requests | Own | Own | Own | Own | Own |
| `users.block` | Read, create and remove the caller’s own blocks | Yes | Yes | Yes | Yes | Yes |
| `profiles.view` | View worker profiles | Yes | Yes | Yes | Yes | Yes |
| `jobs.browse` | Browse open jobs | No | No | Yes | Yes | Yes |
| `recommendations.view` | See AI job recommendations | No | No | Yes | Yes | Yes |
| `offerings.manage` | Create and edit a profile per category | No | No | Own | Own | Own |
| `certificates.submit` | Upload certificates for own offerings and read their review status | No | No | Own | Own | Own |
| `applications.create` | Apply for a job with an optional note, and ask for an AI-drafted note (`POST /v1/jobs/{id}/draft-note`, reads only) | No | No | No | Yes | Yes |
| `applications.view` | Read own application history | No | No | Own | Own | Own |
| `applications.withdraw` | Withdraw an application | No | No | No | Own | Own |
| `payout_account.manage` | Register a payout account | No | No | No | Own | Own |
| `bookings.mark_done` | Mark a job done or upload proof photos while funded | No | No | No | Own | Own |
| `payouts.receive` | Receive a payout | No | No | No | No | Own |
| `jobs.post` | Post, edit and cancel a job | No | Own | No | No | No |
| `applicants.review` | See applicants on own jobs, including profile photos when available. Set or clear the shortlist and reject pending applications on own jobs | No | Own | No | No | No |
| `bookings.hire` | Hire an applicant and resume checkout for an own booking | No | Own | No | No | No |
| `bookings.confirm` | Confirm a job is done | No | Own | No | No | No |
| `bookings.view` | Read own bookings and the other party's first name. Detail includes contact when the booking meets the funding rule in [the booking API](api.md#read-a-booking) | No | Own | No | Own | Own |
| `bookings.cancel` | Quote cancellation on a funded own booking before its original start, and confirm that cancellation (`POST /v1/bookings/{id}/cancel`) | No | Own | No | Own | Own |
| `disputes.raise` | Raise a dispute | No | Own | No | Own | Own |
| `reviews.create` | Submit one review on an own completed booking before its review deadline | No | Own | No | Own | Own |
| `chat.use` | Read or send as a party to an application (send while pending or hired) | No | Own | No | Own | Own |

A signed-in user with no type yet may use `roles.switch` on their own account to pick their first types (S-04). Admin-only staff accounts and suspended users may not.

`reports.create` and `users.block` also cover active admin-only accounts and accounts that have yet to pick a role. `users.block` requires the caller to own the block. Because a blocked action answers `blocked`, a user can tell that someone has blocked them; this is accepted. Removing a shortlist entry is always allowed, even across a block.

FR-22 uses `account.manage` to register devices and send a test push to the
caller's devices. Its `remove_device` access lets any signed-in user, including
a suspended user, remove their own device only. A suspended user is otherwise refused by the API with `403 account_suspended` on every route except `GET /v1/me` (#118). The permissions returned by
`GET /v1/me` continue to describe ordinary account access.

S-07 (#115) also uses `account.manage` on the caller's own account, for reading
the notification list and for marking notifications read. A suspended user is
refused both. No new permission was added.

S-16 settings reads and writes (#159) reuse `account.manage` on the caller’s
own account. `GET /v1/me` includes preferences and `social_providers` (#165)
only when the caller can manage them. Role changes continue to use `roles.switch`. During delivery, the system
can check one notification decision and has no access to settings rows.

An eligible worker needs a verified email and a phone before applying. Hiring
requires a verified email and a phone for both the client and the applicant.
Resuming checkout requires a verified client email and a phone for both booking
parties. An active account can use `account.phone` on itself even before
choosing a role. When a verified email change is pending, the current email
continues to satisfy the verification requirement until the new address is
confirmed.

S-16 account deletion (#160) checks `account.manage` on the caller’s own active
account. After account access is revoked, only the original bearer and request
key together can resume cleanup or read the completion receipt. The deletion
receipt gives no access to other endpoints.

A worker at level 2 can be hired and can mark a job done. A real payout requires
level 3. Payout-account onboarding (#100) saves the provider's token, but the dispatcher
does not read it yet, so test mode still uses a fixed fake destination. The booking client must pass `bookings.confirm` and own the
booking before the API settles it as `jeeker_system`. Only the assigned active
worker can read the payout state through their booking. Provider references
and payout errors stay behind the system role. Finance staff and super admins
see only the failed payments, with their error code (#250).

For FR-21, staff access to chat remains open. An admin account's case permission
does not grant access to messages.

## Admin permission matrix

No admin level below super admin can both judge people and move money. Moderators decide on people and content, and finance decides on money.

| Permission                   | What it allows                                        | Support | Moderator | Finance | Super admin |
| ---------------------------- | ----------------------------------------------------- | ------- | --------- | ------- | ----------- |
| `admin.users.view`           | Look up a user's account, level and history           | Yes     | Yes       | Yes     | Yes         |
| `admin.cases.view`           | Read a job, booking or report for a case | Yes     | Yes       | Yes     | Yes         |
| `admin.verifications.decide` | Approve or reject an ID document                      | No      | Yes       | No      | Yes         |
| `admin.certificates.decide`  | Approve or reject a certificate                       | No      | Yes       | No      | Yes         |
| `admin.jobs.decide`          | Release or remove a job held for review, or remove an open job without a live booking (#351). Never the actor's own job | No      | Yes       | No      | Yes         |
| `support.requests.manage`    | Read and close support requests (not one's own)       | Yes     | Yes       | No      | Yes         |
| `admin.reports.decide`       | Act on or dismiss a report                            | No      | Yes       | No      | Yes         |
| `admin.users.suspend`        | Suspend or restore an account                         | No      | Yes       | No      | Yes         |
| `admin.disputes.resolve`     | Read the queue and case evidence, and settle a dispute on another party’s booking | No      | No        | Yes     | Yes         |
| `admin.ledger.view`          | See the money trail, the daily payment check and the failed payments (#250). Never a failed payment of the actor's own booking | No      | No        | Yes     | Yes         |
| `admin.payments.retry`       | Send a failed refund or payout again (#250). Never one of the actor's own booking | No      | No        | Yes     | Yes         |
| `admin.categories.manage`    | Create and edit categories and their requirements     | No      | No        | No      | Yes         |
| `admin.levels.assign`        | Grant, change or remove an admin level                | No      | No        | No      | Yes         |
| `admin.audit.view`           | Read the audit log                                    | No      | No        | No      | Yes         |

The API checks booking confirmation, cancellation and dispute resolution
permissions against this matrix. It uses `jeeker_system` for the associated
settlement writes. [Database access rules](database.md#access-rules)

Four levels is more structure than a small team needs on day one. Give the founders super admin at launch and hand out the narrower levels as you hire.

## Rules that override the matrix

A "Yes" or "Own" in the matrix is the starting point. Six rules can still refuse the action.

| Rule                  | Effect                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Suspended account     | The user can read their own data and nothing else. Every write is refused                                                        |
| Blocked pair          | Two users where one has blocked the other cannot apply to, shortlist, hire or message each other                                            |
| Ownership             | "Own" is checked against the record every time: the job's client, the application's worker, or either party on a booking         |
| Status                | The record must be in the right state. A worker cannot mark a booking done before it is funded                                   |
| Category requirements | A worker can apply only if every certificate the category requires has been approved. The API and the database both check this (#72, #263) |
| Conflict of interest  | An admin cannot decide on their own ID, their own report or a dispute they are party to, or send a payment of their own booking again |

Every admin action, including reading a chat, is written to the audit log with the admin's name and the time.

## How it is enforced

The API and database enforce permissions. The app mirrors them.

The [endpoint permission suite](../apps/api/src/permissions.endpoints.test.ts) exercises the routes over HTTP with in-memory repositories and checks their methods and paths against the [API access table](api.md#access-by-endpoint).

The `bookings.view` matrix permission lets both workers and clients read their own records at level 2 or higher. The earnings route also requires the worker type, and the payment list and receipt routes also require the client type. An account with both types can use all three routes.

| Layer    | What it does                                                                                                                                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API      | One function runs before every endpoint and checks type, level, ownership and the override rules                                                                                                                                                                                |
| Database | The API uses transaction-local actor context. Grants and row-level security enforce core row ownership and visibility, with guards on protected account fields, derived statistics, booking and application transitions, job moderation and booked prices, and ledger mutation. |
| App      | Web and mobile both hide what the user may not do, using the list from `GET /v1/me`. This is a convenience and is never trusted                                                                                                                                                 |

The verified worker on the booking uses `bookings.mark_done` to upload proof
photos while funded and to mark the job done after it starts. Both booking
parties can read proof through `bookings.view`.

`admin.cases.view` covers jobs, bookings and reports. All four active admin
levels can read report rows through the app database role. Report decisions
remain under `admin.reports.decide` (#111). `admin.ledger.view` covers ledger
entries and the reconciliation alert and details for active finance and super
admins (#121). The daily reconciliation task uses the scheduler's
`tasks.reconcile` service permission. The email outbox task (#310) uses the same scheduler identity and checks `tasks.email_outbox`. The verified webhook and scheduler connect as the
`jeeker_system` database role. The scheduler writes reconciliation results,
and the webhook writes funding, ledger entries and the payments that must go
back (`unmatched_charges`, #218). Of those, staff see only the failed ones,
through `read_failed_payments()` (#250). The webhook may
set the job status to `filled` and the selected application status to `hired`.
The system role has a column-level update grant on `jobs.status`, and a trigger allows only `open` to `filled`, and `filled` back to `open` or to `cancelled` after a cancellation. The API
checks eligibility and applies private response field rules.
[Database access rules](database.md#access-rules)

```
function can(user, permission, record):
    if user.suspended: return isRead(permission) and isOwnerOrParty(user, record)

    if permission starts with "admin.":
        if record belongs to or involves user: return false        // conflict of interest
        return user.adminLevel == SUPER_ADMIN
            or permission in ADMIN_MATRIX[user.adminLevel]

    allowed = APP_MATRIX[CLIENT][level(user)] if user.isClient
            + APP_MATRIX[WORKER][level(user)] if user.isWorker     // both types combine
    if permission not in allowed: return false
    if allowed[permission] == OWN: return isOwnerOrParty(user, record)
    return true

function level(user):
    if user.idVerified and user.payoutRecipient: return 3
    if user.idVerified: return 2
    return 1
```

The two matrices live in one file in the API code. Changing who may do what is then one edit, not a search through every endpoint.

## ID verification and suspension

Level 2 is required for everything the matrix marks no at level 1 and yes or own at level 2, so before posting a job, applying, reviewing applicants, hiring, chat, bookings, disputes, reviews, cancellations and marking done. Refusals carry `id_not_verified` (#67).

Four questions about access are still [open](decisions.md#open): when ID verification is required, public pages on the web, the four admin levels, and whether support may read chats.

Suspension and restoring go only through `public.set_user_suspended()`, which checks the actor, refuses their own row and writes the audit entry. No API role can update `users.suspended_at` directly (#118, #206).

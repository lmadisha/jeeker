# Sprint 11 security review (#158)

Reviewed on 2026-12-13. The review covered tracked source and fixtures, GitHub
Actions secret references, API and payment logs, payout registration, ID image
access, job response projections and HTTP 429 responses.

| Area | Finding | Severity | Fixed in this PR / follow-up |
| --- | --- | --- | --- |
| Tracked secrets | The scan found no private key blocks or recognised provider credentials. Literal matches included test fixtures, placeholders and local database URLs. Both GitHub Actions secret references are bound through `env` and their values are omitted from workflow output. | None observed | Checked |
| API logs | The dev API printed its configured PIN, and several paths logged adapter error metadata or record identifiers. | Medium | Fixed. Those paths use fixed messages or internal result codes. Payment webhook alarms include the alarm kind and allow opaque UUIDs for the event and booking so operators can correlate the alarm with provider and booking records. The alarms omit values outside the UUID format, provider-supplied free text, amounts, payloads, and phone, bank and address data. |
| Payout registration | The API sends bank details to the payment adapter. The PostgreSQL repository stores the provider token and timestamp, and GET and POST responses expose only status and timestamps. The replay store receives a keyed fingerprint of the bank details. | None observed in the API | Checked with fake-provider tests. Verify the live adapter at rollout. |
| ID document images | The upload and submission status expose no image or object key. The admin image route checks verification permission and ownership conflict, then returns a five-minute signed read URL with `Cache-Control: no-store`. | None observed in the API | Checked with fake-storage tests. Verify the deployed bucket's access at rollout. |
| Booking detail | Workers could still see the address after completion. | Medium | Fixed. A worker sees it only with verified funding while the booking is funded, marked done or disputed. The job's own client retains address access in completed booking detail. Contact uses its existing eligibility. |
| Other job responses | Owner job detail and writes include private location fields. Job lists, worker detail and recommendations use explicit projections with area and rounded distance where applicable. Applications, booking lists, staff views, chat threads, notifications and push omit the structured exact location. | None observed in the response projections | Checked. Added tests for applicants, other workers and anonymous callers. |
| Public job text | The area, title and description are client-entered text. A client can disclose an address there. Titles also appear in notifications and pushes. | Medium | Posting and editing refuse a title, description or area that repeats the private address (#285). Rewording it on purpose is not recognised, and an older post is checked at its next edit. |
| Database boundary | The API role can select full rows for visible jobs. Column privacy currently depends on each repository's response projection, even after worker address access ends in the API. | Medium | Follow-up. Restrict exact job location at the database read boundary. |
| Browse distance | Open job detail, browse and recommendations use rounded distance derived from the exact point. Privacy depends on the precision and query policy as well as field omission. | Medium | Follow-up. Review distance privacy for repeated queries. |
| Sign-in replay | Successful auth replays retained the raw request fingerprint, including submitted PINs, and cached session responses in an unbounded process-local map. | Medium | Fixed. The store keeps a keyed hash of the request, holds at most 10,000 answers and repeats the answer of a code endpoint for 10 minutes at most, the life of a code (#288, #308, #314). |
| Rate limits | Draft-note already returned `rate_limited` with `Retry-After`. PIN resend, PIN attempts and test pushes used separate codes, and the PIN attempt cap omitted the header. | Low | Fixed. Every 429 now uses the same error code and retry fields. The attempt cap still requires a fresh PIN. Changes are also limited per account in the database, with drafts and test pushes (#382). Reading and the limit per connection are the firewall's (#406). |

Source and local HTTP tests cover API behaviour. The review did not verify
deployed storage access or a live payment adapter. No outside penetration test
was performed.

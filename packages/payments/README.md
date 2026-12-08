# payments

Server-only payment contract for the API. `PaymentProvider` starts checkout for a hold,
releases payouts, refunds funds, and verifies provider messages from the original
body bytes and headers. Checkout returns a URL. The API relies on a verified charge
success event to confirm funding.

Verification does not reject replays. Callers MUST dedupe on `event.id` before
acting. The webhook handler in #54 uses the ledger's unique `provider_event_id`
column. Real adapters should reject stale messages using the provider's
timestamp header if one is available.

The API passes the booking ID as the reference for every write. It reuses the same
idempotency key and request fields when retrying an operation. Amounts use
`Money` from `@jeeker/shared` with positive integer cents and an ISO 4217 currency code.

`FakePaymentProvider` from `@jeeker/payments/testing` keeps one simulated hold per
booking reference and tracks the balance available for payouts and refunds.
Successful writes are cached per
operation and key for the life of the instance. Reuse of a key for a different
request is rejected. Pass a test signing secret to the constructor and use
`signMessage(rawBody)` to produce HMAC-SHA256 headers for verification tests.
Pass the same raw bytes to `verifyMessage`. It returns an event or a failure.

Run the API contract tests with `pnpm test apps/api/src/payment-provider.test.ts`.

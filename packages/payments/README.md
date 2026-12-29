# payments

Server-only payment contract for the API. `PaymentProvider` starts checkout for a hold,
releases payouts, refunds funds, and verifies provider messages from the original
body bytes and headers. Checkout returns a URL. The API relies on a verified charge
success event to confirm funding.

Verification does not reject replays. Callers MUST dedupe on `event.id` before
acting. It names the charge, not the message: every message about one charge has
the same ID. The webhook handler saves it as `provider_event_id`, in the ledger or,
if the charge cannot fund its booking, in `unmatched_charges` (#218). Real adapters
should reject stale messages using the provider's timestamp header if one is
available.

The API passes the booking ID as the reference of a checkout, a payout and a
refund. It reuses the same idempotency key and request fields when retrying an
operation. Amounts use `Money` from `@jeeker/shared` with positive integer cents
and an ISO 4217 currency code.

`refundCharge` pays back exactly one charge, in full. The hold and the other charges
of the same reference stay as they are. Its reference is the one that came with the
charge, so it can name no booking.

A real adapter must also keep to this (#225):

- The ID and the reference of a charge have at most 255 characters. The database
  refuses longer ones, and the webhook answers 500 each time.
- The ID of a charge never starts with `refund:`, `release:` or `fee:`. Those are
  our own keys in the ledger.
- A repeated key gives the same operation, no matter how much later. Staff can send
  a failed payment again weeks after the first try (#250). If the provider forgets
  its keys, the adapter looks up the earlier operation before it sends.
- Every call ends by itself after a time limit. The callers set none.
- Each environment has its own provider account. Otherwise the daily check and the
  charge IDs of two environments mix.

`FakePaymentProvider` from `@jeeker/payments/testing` keeps one simulated hold per
booking reference and tracks the balance available for payouts and refunds.
Successful writes are cached per
operation and key for the life of the instance. Reuse of a key for a different
request is rejected. Pass a test signing secret to the constructor and use
`signMessage(rawBody)` to produce HMAC-SHA256 headers for verification tests.
Pass the same raw bytes to `verifyMessage`. It returns an event or a failure.

Run the API contract tests with `pnpm test apps/api/src/payment-provider.test.ts`.

---
paths:
  - "apps/api/**"
---

# API rules

- Every handler starts with `can(user, permission, record)`. The user id comes from the token, never from the body.
- Every POST reads `Idempotency-Key` and returns the first response on a repeat.
- Errors use the one shape in docs/api.md, with a code from its error table.
- Booking status changes happen inside one database transaction, with the booking row locked.
- Only the payment webhook handler may set a booking to funded.
- Payment provider calls go through `packages/payments`. Never call a provider directly.
- Log ids and codes. Never log bodies that may hold bank details, ID documents or tokens.

---
name: new-endpoint
description: Adds or changes an API endpoint in Jeeker. Use when a task names an endpoint from docs/api.md or needs a new one.
---

# Add an endpoint

1. Find the endpoint in docs/api.md: its caller, minimum level, permission and requirement ID. If it is not there, stop and ask.
2. Read the matching function in docs/pseudocode.md if one exists.
3. Ask the `test-writer` sub-agent for tests covering: allowed caller, wrong type, level too low, not the owner, wrong status, and a retry with the same Idempotency-Key.
4. Implement the handler in `apps/api`: `can()` first, then validation, then the work inside one transaction.
5. Return errors in the shape and with the codes from docs/api.md.
6. Run the endpoint's tests, then types and lint.
7. If the contract changed, update docs/api.md in the same pull request.
8. If money or permissions are involved, run `money-permissions-reviewer` before opening the pull request.

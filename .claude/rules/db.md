---
paths:
  - "database/**"
---

# Database rules

Full guide: docs/database-structure.md. Table definitions: docs/database.md.

- Plain PostgreSQL only. No vendor functions, schemas, roles or extensions other than PostGIS (and pgTAP in tests).
- Create a migration with `dbmate new <verb>_<object>`. Write the change under `-- migrate:up` and its reverse under `-- migrate:down`.
- Apply it with `dbmate up`. That rewrites `database/schema/schema.sql`; never edit that file by hand.
- Read `schema/schema.sql` to learn what a table looks like. Do not read the migrations folder.
- Migrations are forward-only in any shared environment. Never edit a merged migration; add a new one.
- One migration per pull request, named `<verb>_<object>`.
- Adding an enum value: start the file with `-- migrate:up transaction:false`.
- Every table holding money or personal data enables row-level security in the same migration. Policies read the actor from `public.current_api_actor()`, which accepts `app.user_id` only with the API's proof. No setting gives the rights of the system: that work runs as `jeeker_system`. Every policy gets a test in `database/tests/`.
- Every function sets `search_path = pg_catalog, pg_temp`.
- Money is `bigint` cents plus a `char(3)` currency. Time is `timestamptz`.
- Add new columns at the end of a table, nullable or with a default.
- Grant only what `jeeker_app` needs. Never grant it DDL.
- Never run a drop, a reset or any command against a remote database.

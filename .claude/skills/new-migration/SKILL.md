---
name: new-migration
description: Changes the Jeeker database schema or data, including row-level security and its tests. Use when a task needs a new table, column, index, policy, view or reference data.
---

# Change the database

Read docs/database-structure.md once if the layout is unfamiliar. Read `database/schema/schema.sql` for the current shape of a table.

## A schema change

1. Read the relevant section of docs/database.md. Do not read the whole file.
2. Create the file: `dbmate new <verb>_<object>`.
3. Write the change under `-- migrate:up` and its reverse under `-- migrate:down`. One small change per migration.
4. For a table holding money or personal data: enable row-level security, add policies that use `current_setting('app.user_id', true)` and `app.system`, and add the grants for `jeeker_app` and `jeeker_readonly`.
5. Apply it: `dbmate up`. Check that `dbmate rollback && dbmate up` also works.
6. Add a test for every policy in `database/tests/<table>_<what>.test.sql`: the owner can, a stranger cannot, and an admin or system path can where the access rules say so.
7. Run `pnpm test:db`, then `pnpm gen:types`.
8. Update docs/database.md in the same pull request.
9. Run the `db-reviewer` sub-agent before opening the pull request.

## A data change

1. Create the file with `dbmate new seed_<object>` or `backfill_<object>`.
2. Write SQL that is safe to run twice, such as `on conflict do nothing`.
3. Apply locally with `dbmate up` and check the result.

## Never

- Edit a migration that has been merged.
- Edit `schema/schema.sql` by hand.
- Use a vendor function, schema or role.
- Run anything against a remote database.

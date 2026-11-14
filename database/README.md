# Database

Plain SQL for PostgreSQL 15 or newer with PostGIS. Runs on AWS RDS or Aurora,
Google Cloud SQL or AlloyDB, or the container below. Full guide:
`docs/database-structure.md`.

```bash
cp .env.example .env
pnpm db:up          # start local PostgreSQL with PostGIS and the three roles
dbmate up           # apply migrations and rewrite schema/schema.sql
pnpm test:db        # run the pgTAP tests
```

`dbmate new <verb>_<object>` creates a migration. Never edit `schema/schema.sql`
or a merged migration. Install dbmate with `brew install dbmate`.

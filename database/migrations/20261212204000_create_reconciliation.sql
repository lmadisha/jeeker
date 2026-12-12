-- migrate:up
create table public.reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  period_from timestamptz not null,
  period_to timestamptz not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  status text not null check (status in ('ok', 'differences', 'failed')),
  checked_count integer not null check (checked_count >= 0),
  difference_count integer not null check (difference_count between 0 and checked_count),
  check (period_from < period_to and finished_at >= started_at),
  check ((status = 'differences') = (difference_count > 0)),
  check (status <> 'failed' or checked_count = 0),
  unique (period_from, period_to)
);

create index reconciliation_runs_latest_idx on public.reconciliation_runs (period_to desc, finished_at desc, id desc);

create table public.reconciliation_differences (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.reconciliation_runs(id) on delete cascade,
  kind text not null check (kind in ('missing_in_ledger', 'missing_at_provider', 'amount_mismatch')),
  reference text not null check (reference <> ''),
  ledger_cents bigint check (ledger_cents between 1 and 9007199254740991),
  provider_cents bigint check (provider_cents between 1 and 9007199254740991),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  check ((ledger_cents is null) = (kind = 'missing_in_ledger')),
  check ((provider_cents is null) = (kind = 'missing_at_provider')),
  check (kind <> 'amount_mismatch' or ledger_cents <> provider_cents),
  unique (run_id, kind, reference)
);

revoke all on public.reconciliation_runs, public.reconciliation_differences from public, jeeker_app, jeeker_system, jeeker_readonly;
grant select on public.reconciliation_runs, public.reconciliation_differences to jeeker_app;
grant select, insert, update on public.reconciliation_runs to jeeker_system;
grant select, insert, delete on public.reconciliation_differences to jeeker_system;

alter table public.reconciliation_runs enable row level security;
alter table public.reconciliation_differences enable row level security;

create policy reconciliation_runs_staff_select on public.reconciliation_runs for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() as actor
    where actor.is_active and actor.admin_level in ('finance', 'super_admin')
  ));
create policy reconciliation_differences_staff_select on public.reconciliation_differences for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() as actor
    where actor.is_active and actor.admin_level in ('finance', 'super_admin')
  ));
create policy reconciliation_runs_system on public.reconciliation_runs for all to jeeker_system
  using (true) with check (true);
create policy reconciliation_differences_system on public.reconciliation_differences for all to jeeker_system
  using (true) with check (true);

-- migrate:down
drop table public.reconciliation_differences;
drop table public.reconciliation_runs;

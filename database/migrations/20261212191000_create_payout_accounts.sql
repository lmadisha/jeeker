-- migrate:up

-- The payment provider's token for a worker's bank account (FR-15, W-14). The bank details go to the
-- provider and are never stored, so this table has no column for them.
create table public.payout_accounts (
  user_id        uuid primary key references public.users (id) on delete cascade,
  provider_token text not null check (length(provider_token) between 1 and 200),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- The API can write the token but never read it back. The payout dispatcher reads it in a later change.
revoke all on public.payout_accounts from public, jeeker_app, jeeker_readonly;
grant select (user_id, created_at, updated_at) on public.payout_accounts to jeeker_app;
grant insert (user_id, provider_token) on public.payout_accounts to jeeker_app;
grant update (provider_token, updated_at) on public.payout_accounts to jeeker_app;
alter table public.payout_accounts enable row level security;

-- An active worker reads, inserts and updates only their own row. There is no delete.
create policy payout_accounts_worker_select on public.payout_accounts for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = payout_accounts.user_id
  ));

create policy payout_accounts_worker_insert on public.payout_accounts for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = payout_accounts.user_id
  ));

create policy payout_accounts_worker_update on public.payout_accounts for update to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = payout_accounts.user_id
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = payout_accounts.user_id
  ));

-- migrate:down

drop table public.payout_accounts;

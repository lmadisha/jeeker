-- migrate:up
create table public.blocks (
  blocker_id uuid not null references public.users (id) on delete cascade,
  blocked_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_id_idx on public.blocks (blocked_id);

alter table public.blocks enable row level security;
grant select, delete on public.blocks to jeeker_app;
grant insert (blocker_id, blocked_id) on public.blocks to jeeker_app;

create policy blocks_actor_select on public.blocks for select to jeeker_app
  using (blocker_id = (select actor_id from public.current_api_actor()));

create policy blocks_actor_insert on public.blocks for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a where a.is_active and a.actor_id = blocks.blocker_id
  ));

create policy blocks_actor_delete on public.blocks for delete to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a where a.is_active and a.actor_id = blocks.blocker_id
  ));

-- The migration owner owns this view and the table. The view exposes exactly one
-- boolean for the active request actor and the peer set by the API transaction.
-- The invoker function therefore needs no access to incoming block rows.
create view public.block_pair_status with (security_barrier = true) as
  select exists (
    select 1 from public.current_api_actor() a
    join public.blocks b on (b.blocker_id, b.blocked_id) = (a.actor_id, peer.id)
                         or (b.blocker_id, b.blocked_id) = (peer.id, a.actor_id)
    where a.is_active
  ) as blocked
  from (select nullif(current_setting('app.block_peer_id', true), '')::uuid as id) peer;

grant select on public.block_pair_status to jeeker_app;

create function public.is_blocked_between() returns boolean
language sql stable security invoker
set search_path = pg_catalog
as $$ select blocked from public.block_pair_status $$;
revoke execute on function public.is_blocked_between() from public;
grant execute on function public.is_blocked_between() to jeeker_app;

-- migrate:down
drop function public.is_blocked_between();
drop view public.block_pair_status;
drop table public.blocks;

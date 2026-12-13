-- migrate:up
create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id),
  category text not null check (category in ('account', 'payment', 'booking', 'safety', 'other')),
  -- Keep the length aligned with SUPPORT_MESSAGE_MAX_LENGTH in packages/shared.
  message text not null check (message ~ '[^[:space:]]' and char_length(message) <= 2000),
  booking_id uuid references public.bookings(id),
  status text not null default 'open',
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.users(id),
  request_key text not null check (char_length(request_key) between 1 and 255),
  close_key text check (char_length(close_key) between 1 and 255),
  unique (user_id, request_key),
  constraint support_requests_close_key_unique unique (closed_by, close_key),
  check (
    (status = 'open' and closed_at is null and closed_by is null and close_key is null)
    or (status = 'closed' and closed_at is not null and closed_by is not null and closed_by <> user_id and close_key is not null)
  )
);

-- "Mine, newest first" and the staff queue (open rows, oldest first).
create index support_requests_user_created_idx on public.support_requests (user_id, created_at desc);
create index support_requests_open_created_idx on public.support_requests (created_at, id) where status = 'open';

alter table public.support_requests enable row level security;
revoke all on public.support_requests from public, jeeker_app, jeeker_readonly;
grant select on public.support_requests to jeeker_app;
grant insert (user_id, category, message, booking_id, request_key) on public.support_requests to jeeker_app;

create policy support_requests_owner_select on public.support_requests for select to jeeker_app
using (user_id = (select actor_id from public.current_api_actor()));

create policy support_requests_owner_insert on public.support_requests for insert to jeeker_app
with check (
  user_id = (select actor_id from public.current_api_actor() where is_active)
  and (booking_id is null or exists (
    select 1 from public.bookings b where b.id = booking_id
    and (b.client_id = user_id or b.worker_id = user_id)
  ))
);

create policy support_requests_staff_select on public.support_requests for select to jeeker_app
using (exists (
  select 1 from public.current_api_actor() where is_active and admin_level in ('support', 'moderator', 'super_admin')
));

create function public.close_support_request(p_id uuid, p_key text) returns table (item public.support_requests, replayed boolean)
language plpgsql security definer set search_path = pg_catalog as $$
declare
  caller uuid;
  current_item public.support_requests;
begin
  select actor_id into caller from public.current_api_actor()
  where is_active and admin_level in ('support', 'moderator', 'super_admin');
  if caller is null then
    raise exception using errcode = '42501', message = 'Staff access required';
  end if;

  select * into current_item from public.support_requests where id = p_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Support request not found';
  end if;
  if current_item.user_id = caller then
    raise exception using errcode = '42501', message = 'Cannot close your own support request';
  end if;
  if exists (select 1 from public.support_requests where closed_by = caller and close_key = p_key and id <> p_id) then
    raise unique_violation using constraint = 'support_requests_close_key_unique';
  end if;
  replayed := current_item.closed_by = caller and current_item.close_key = p_key;
  -- Closing an already-closed request changes nothing: the closed row comes back with replayed = false
  -- unless the same staff member and key closed it.
  if current_item.status = 'open' then
    update public.support_requests set status = 'closed', closed_at = now(), closed_by = caller, close_key = p_key
    where id = p_id returning * into current_item;
    insert into public.audit_log (actor_id, action, target_type, target_id)
    values (caller, 'support_request.close', 'support_request', p_id);
  end if;
  item := current_item;
  replayed := coalesce(replayed, false);
  return next;
end
$$;

revoke all on function public.close_support_request(uuid, text) from public;
grant execute on function public.close_support_request(uuid, text) to jeeker_app;

-- migrate:down
drop function public.close_support_request(uuid, text);
drop index public.support_requests_open_created_idx;
drop index public.support_requests_user_created_idx;
drop table public.support_requests;

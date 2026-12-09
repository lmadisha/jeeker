-- migrate:up
grant select on public.bookings, public.applications, public.jobs to jeeker_system;
grant update (status, funded_at, expires_at, auto_release_at, review_window_ends_at)
  on public.bookings to jeeker_system;
grant update (status) on public.applications to jeeker_system;
grant select, insert on public.ledger_entries to jeeker_system;

create policy bookings_system_select on public.bookings for select to jeeker_system using (true);
create policy bookings_system_update on public.bookings for update to jeeker_system using (true) with check (true);
create policy applications_system_select on public.applications for select to jeeker_system using (true);
create policy applications_system_update on public.applications for update to jeeker_system using (true) with check (true);
create policy jobs_system_select on public.jobs for select to jeeker_system using (true);
create policy ledger_entries_system_select on public.ledger_entries for select to jeeker_system using (true);
create policy ledger_entries_system_insert on public.ledger_entries for insert to jeeker_system with check (true);

revoke insert on public.ledger_entries from jeeker_app;
drop policy ledger_entries_api_insert on public.ledger_entries;

alter policy bookings_api_select on public.bookings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id in (bookings.client_id, bookings.worker_id)
      or (a.is_active and a.admin_level is not null)
  ));

alter policy bookings_api_update on public.bookings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (
      a.actor_id in (bookings.client_id, bookings.worker_id)
      or a.admin_level in ('finance', 'super_admin')
    )
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (
      a.actor_id in (bookings.client_id, bookings.worker_id)
      or a.admin_level in ('finance', 'super_admin')
    )
  ));

alter policy applications_api_select on public.applications
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id = applications.worker_id or (a.is_active and a.is_client and exists (
      select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
    ))
  ));

alter policy applications_api_update on public.applications
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (
      a.actor_id = applications.worker_id or (a.is_client and exists (
        select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
      ))
    )
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (
      a.actor_id = applications.worker_id or (a.is_client and exists (
        select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
      ))
    )
  ));

alter policy ledger_entries_api_select on public.ledger_entries
  using (exists (
    select 1 from public.current_api_actor() a
    where (a.is_active and a.admin_level in ('finance', 'super_admin'))
      or exists (
        select 1 from public.bookings b
        where b.id = ledger_entries.booking_id and a.actor_id in (b.client_id, b.worker_id)
      )
  ));

create or replace function public.guard_booking_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  if (new.expires_at, new.funded_at, new.auto_release_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.auto_release_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if old.status <> 'funded' and new.status = 'funded' then
    raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    return new;
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id = old.client_id and old.status = 'marked_done' and new.status = 'completed')
    or (actor.actor_id in (old.client_id, old.worker_id) and (
      (old.status = 'funded' and new.status = 'cancelled')
      or (old.status in ('funded', 'marked_done') and new.status = 'disputed')
    ))
    or (actor.admin_level in ('finance', 'super_admin') and old.status = 'disputed'
      and new.status in ('completed', 'refunded'))
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;

create or replace function public.guard_application_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  if actor.actor_id = old.worker_id and new.shortlisted = old.shortlisted
    and (new.status = old.status or (old.status = 'pending' and new.status = 'withdrawn')) then
    return new;
  end if;

  if actor.is_client and new.note is not distinct from old.note
    and (new.status = old.status or (old.status = 'pending' and new.status = 'rejected'))
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.client_id = actor.actor_id) then
    return new;
  end if;

  raise exception 'application update is not allowed for this actor' using errcode = '42501';
end
$$;

create function public.require_verified_booking_hold() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if new.status is distinct from 'funded' then
    return new;
  end if;

  -- A hold can reference only a booking that already exists.
  if tg_op = 'UPDATE' then
    if old.status = 'funded' then
      return new;
    end if;
    if old.status = 'awaiting_payment' and exists (
      select 1 from public.ledger_entries entry
      where entry.booking_id = new.id and entry.type = 'hold'
        and entry.provider_event_id is not null and entry.currency = new.currency
        and entry.amount_cents = new.price_cents::numeric + new.fee_cents
    ) then
      return new;
    end if;
  end if;

  raise exception 'funding requires an unpaid booking and a verified hold for its total and currency'
    using errcode = '23514';
end
$$;
revoke execute on function public.require_verified_booking_hold() from public;
create trigger bookings_require_verified_hold before insert or update of status on public.bookings
  for each row execute function public.require_verified_booking_hold();

create function public.check_ledger_currency() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if exists (
    select 1 from public.bookings booking
    where booking.id = new.booking_id and booking.currency <> new.currency
  ) then
    raise exception 'ledger entry currency must match the booking currency' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke execute on function public.check_ledger_currency() from public;
create trigger ledger_entries_check_currency before insert on public.ledger_entries
  for each row execute function public.check_ledger_currency();

-- migrate:down
drop trigger ledger_entries_check_currency on public.ledger_entries;
drop function public.check_ledger_currency();
drop trigger bookings_require_verified_hold on public.bookings;
drop function public.require_verified_booking_hold();

alter policy bookings_api_select on public.bookings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id in (bookings.client_id, bookings.worker_id)
      or (a.is_active and a.admin_level is not null)
  ));

alter policy bookings_api_update on public.bookings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id in (bookings.client_id, bookings.worker_id)
      or a.admin_level in ('finance', 'super_admin')
    ))
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id in (bookings.client_id, bookings.worker_id)
      or a.admin_level in ('finance', 'super_admin')
    ))
  ));

alter policy applications_api_select on public.applications
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = applications.worker_id or (a.is_active and a.is_client and exists (
      select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
    ))
  ));

alter policy applications_api_update on public.applications
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id = applications.worker_id or (a.is_client and exists (
        select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
      ))
    ))
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id = applications.worker_id or (a.is_client and exists (
        select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
      ))
    ))
  ));

alter policy ledger_entries_api_select on public.ledger_entries
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.admin_level in ('finance', 'super_admin'))
      or exists (
        select 1 from public.bookings b
        where b.id = ledger_entries.booking_id and a.actor_id in (b.client_id, b.worker_id)
      )
  ));

create or replace function public.guard_booking_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();
  if actor.is_system then
    return new;
  end if;

  if (new.expires_at, new.funded_at, new.auto_release_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.auto_release_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require system context' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    return new;
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id = old.client_id and old.status = 'marked_done' and new.status = 'completed')
    or (actor.actor_id in (old.client_id, old.worker_id) and (
      (old.status = 'funded' and new.status = 'cancelled')
      or (old.status in ('funded', 'marked_done') and new.status = 'disputed')
    ))
    or (actor.admin_level in ('finance', 'super_admin') and old.status = 'disputed'
      and new.status in ('completed', 'refunded'))
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;

create or replace function public.guard_application_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();
  if actor.is_system then
    return new;
  end if;

  if actor.actor_id = old.worker_id and new.shortlisted = old.shortlisted
    and (new.status = old.status or (old.status = 'pending' and new.status = 'withdrawn')) then
    return new;
  end if;

  if actor.is_client and new.note is not distinct from old.note
    and (new.status = old.status or (old.status = 'pending' and new.status = 'rejected'))
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.client_id = actor.actor_id) then
    return new;
  end if;

  raise exception 'application update is not allowed for this actor' using errcode = '42501';
end
$$;

grant insert on public.ledger_entries to jeeker_app;
create policy ledger_entries_api_insert on public.ledger_entries for insert to jeeker_app
  with check ((select is_system from public.current_api_actor()));

drop policy bookings_system_select on public.bookings;
drop policy bookings_system_update on public.bookings;
drop policy applications_system_select on public.applications;
drop policy applications_system_update on public.applications;
drop policy jobs_system_select on public.jobs;
drop policy ledger_entries_system_select on public.ledger_entries;
drop policy ledger_entries_system_insert on public.ledger_entries;

revoke select on public.bookings, public.applications, public.jobs from jeeker_system;
revoke update (status, funded_at, expires_at, auto_release_at, review_window_ends_at)
  on public.bookings from jeeker_system;
revoke update (status) on public.applications from jeeker_system;
revoke select, insert on public.ledger_entries from jeeker_system;

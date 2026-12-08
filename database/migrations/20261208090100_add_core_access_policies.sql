-- migrate:up

revoke all on users, categories, offerings, jobs, applications, bookings, ledger_entries
  from public, jeeker_app, jeeker_readonly;

grant select on categories to jeeker_app, jeeker_readonly;
grant select (id, phone, first_name, surname, photo_path, country, is_client, is_worker,
              id_verified, admin_level, suspended_at, created_at) on users to jeeker_app;
grant insert on users to jeeker_app;
grant select, insert on offerings, jobs, applications, bookings, ledger_entries to jeeker_app;
grant update (phone, first_name, surname, photo_path, date_of_birth, country,
              is_client, is_worker, id_verified, payout_recipient, admin_level, suspended_at)
  on users to jeeker_app;
grant update (category_id, rate_cents, currency, base_location, max_distance_km,
              availability, is_active, jobs_completed, rating_avg, cancellations)
  on offerings to jeeker_app;
grant update (category_id, title, description, starts_at, location, address, country,
              price_cents, currency, workers_needed, applicant_cap, accepting_applications, status)
  on jobs to jeeker_app;
grant update (note, shortlisted, status) on applications to jeeker_app;
grant update (status, expires_at, funded_at, marked_done_at, auto_release_at, review_window_ends_at)
  on bookings to jeeker_app;

alter table users enable row level security;
alter table offerings enable row level security;
alter table jobs enable row level security;
alter table applications enable row level security;
alter table bookings enable row level security;
alter table ledger_entries enable row level security;

-- The migrator owns users and can read the actor without re-entering its policy.
-- An empty result denies access when neither of the two request contexts is valid.
create function public.current_api_actor()
returns table (
  actor_id uuid, is_client boolean, is_worker boolean,
  admin_level public.admin_level, is_active boolean, is_system boolean
)
language sql stable security definer
set search_path = pg_catalog
as $$
  with context as (
    select nullif(current_setting('app.user_id', true), '') as user_id,
           current_setting('app.system', true) as system_mode
  )
  select u.id, u.is_client, u.is_worker, u.admin_level, u.suspended_at is null, false
  from context c
  join public.users u on u.id = case
    when c.system_mode = 'off' and c.user_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then c.user_id::uuid
  end
  union all
  select null, false, false, null, false, true
  from context where system_mode = 'on' and user_id is null
$$;
revoke execute on function public.current_api_actor() from public, jeeker_readonly;
grant execute on function public.current_api_actor() to jeeker_app;

create function public.current_user_private_fields()
returns table (date_of_birth date, payout_recipient text)
language sql stable security definer
set search_path = pg_catalog
as $$
  select u.date_of_birth, u.payout_recipient
  from public.current_api_actor() a
  join public.users u on u.id = a.actor_id
$$;
revoke execute on function public.current_user_private_fields() from public, jeeker_readonly;
grant execute on function public.current_user_private_fields() to jeeker_app;

create function public.user_private_fields(p_user_id uuid)
returns table (date_of_birth date, payout_recipient text)
language sql stable security definer
set search_path = pg_catalog
as $$
  select u.date_of_birth, u.payout_recipient
  from public.users u
  where u.id = p_user_id
    and exists (select 1 from public.current_api_actor() a where a.is_system)
$$;
revoke execute on function public.user_private_fields(uuid) from public, jeeker_readonly;
grant execute on function public.user_private_fields(uuid) to jeeker_app;

create policy users_api_select on users for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = users.id or a.is_active
  ));

create policy users_api_insert on users for insert to jeeker_app
  with check ((select is_system from public.current_api_actor()));

create policy users_api_update on users for update to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id = users.id or a.admin_level in ('moderator', 'super_admin')
    ))
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id = users.id or a.admin_level in ('moderator', 'super_admin')
    ))
  ));

create function public.guard_user_update() returns trigger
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

  if actor.actor_id = old.id then
    if new.id_verified is distinct from old.id_verified
      or new.suspended_at is distinct from old.suspended_at
      or new.admin_level is distinct from old.admin_level
      or new.payout_recipient is distinct from old.payout_recipient
      or new.date_of_birth is distinct from old.date_of_birth
      or new.country is distinct from old.country then
      raise exception 'account edits cannot change protected fields' using errcode = '42501';
    end if;
  else
    -- Moderators can verify and suspend. Super admins can also assign admin levels.
    if (to_jsonb(new) - array['id_verified', 'suspended_at', 'admin_level'])
         is distinct from (to_jsonb(old) - array['id_verified', 'suspended_at', 'admin_level'])
      or (actor.admin_level <> 'super_admin' and new.admin_level is distinct from old.admin_level) then
      raise exception 'admin account updates are limited to assigned actions' using errcode = '42501';
    end if;
  end if;

  return new;
end
$$;
revoke execute on function public.guard_user_update() from public;
create trigger users_guard_update before update on users
  for each row execute function public.guard_user_update();

create policy offerings_api_select on offerings for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.is_active or a.actor_id = offerings.worker_id
  ));

create policy offerings_api_insert on offerings for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and a.actor_id = offerings.worker_id
      and offerings.jobs_completed = 0 and offerings.rating_avg is null and offerings.cancellations = 0)
  ));

create policy offerings_api_update on offerings for update to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and a.actor_id = offerings.worker_id)
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and a.actor_id = offerings.worker_id)
  ));

create function public.guard_offering_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user = 'jeeker_app'
    and (new.jobs_completed, new.rating_avg, new.cancellations)
      is distinct from (old.jobs_completed, old.rating_avg, old.cancellations)
    and (select is_system from public.current_api_actor()) is not true then
    raise exception 'offering statistics require system context' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function public.guard_offering_update() from public;
create trigger offerings_guard_update before update on offerings
  for each row execute function public.guard_offering_update();

-- Booking visibility depends only on the actor, so job and ledger visibility
-- can use a booking lookup without recursing through RLS.
create policy bookings_api_select on bookings for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id in (bookings.client_id, bookings.worker_id)
      or (a.is_active and a.admin_level is not null)
  ));

create policy bookings_api_insert on bookings for insert to jeeker_app
  with check (
    bookings.status = 'awaiting_payment' and bookings.funded_at is null
    and bookings.expires_at is null and bookings.marked_done_at is null
    and bookings.auto_release_at is null and bookings.review_window_ends_at is null
    and exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.is_client and a.actor_id = bookings.client_id
    )
  );

-- Run the cross-table check as the owner so the trigger can lock the job
-- without depending on the caller's grants or re-entering the RLS policies.
create function public.guard_booking_insert() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if not exists (
    select 1
    from public.current_api_actor() a
    join public.jobs j on j.client_id = a.actor_id
    join public.applications ap on ap.job_id = j.id
    where a.is_active and a.is_client and a.actor_id = new.client_id
      and j.id = new.job_id and j.status = 'open'
      and j.price_cents = new.price_cents and j.currency = new.currency
      and j.starts_at = new.original_starts_at
      and ap.id = new.application_id and ap.worker_id = new.worker_id
      and ap.worker_id <> j.client_id and ap.status = 'pending'
    for no key update of j
    for share of ap
  ) then
    raise exception 'booking must match an open job and pending application' using errcode = '42501';
  end if;
  -- Version the job as well as locking it. A concurrent job edit with
  -- an older repeatable-read snapshot must retry rather than miss the booking.
  update public.jobs set price_cents = price_cents where id = new.job_id;
  return new;
end
$$;
revoke execute on function public.guard_booking_insert() from public;
create trigger bookings_guard_insert before insert on bookings
  for each row when (current_user = 'jeeker_app') execute function public.guard_booking_insert();

create policy bookings_api_update on bookings for update to jeeker_app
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

create function public.guard_booking_update() returns trigger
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
revoke execute on function public.guard_booking_update() from public;
create trigger bookings_guard_update before update on bookings
  for each row execute function public.guard_booking_update();

create policy jobs_api_select on jobs for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = jobs.client_id or (a.is_active and (
      jobs.status = 'open' or a.admin_level is not null or exists (
        select 1 from public.bookings b
        where b.job_id = jobs.id and b.worker_id = a.actor_id and b.funded_at is not null
          and b.status in ('funded', 'marked_done', 'completed', 'disputed')
      )
    ))
  ));

create policy jobs_api_insert on jobs for insert to jeeker_app
  with check (
    exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.is_client and a.actor_id = jobs.client_id
    )
    and exists (
      select 1 from public.categories c
      where c.id = jobs.category_id and c.is_active
        and (jobs.status = 'in_review' or (jobs.status = 'open' and not c.needs_review))
    )
  );

create policy jobs_api_update on jobs for update to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id = jobs.client_id or a.admin_level in ('moderator', 'super_admin')
    ))
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and (
      a.actor_id = jobs.client_id or a.admin_level in ('moderator', 'super_admin')
    ))
  ));

create function public.guard_job_price() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if exists (select 1 from public.bookings b where b.job_id = old.id) then
    raise exception 'job price, currency and start time are fixed once booked' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function public.guard_job_price() from public;
create trigger jobs_guard_price before update on jobs
  for each row
  when ((new.price_cents, new.currency, new.starts_at) is distinct from (old.price_cents, old.currency, old.starts_at))
  execute function public.guard_job_price();

create function public.guard_job_update() returns trigger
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

  if actor.admin_level in ('moderator', 'super_admin')
    and old.status = 'in_review' and new.status in ('open', 'cancelled')
    and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then
    return new;
  end if;

  if actor.actor_id = old.client_id and (
    new.status = old.status or (old.status = 'open' and new.status = 'cancelled')
  ) and not (
    new.status = 'open' and new.category_id <> old.category_id and exists (
      select 1 from public.categories c where c.id = new.category_id and c.needs_review
    )
  ) then
    return new;
  end if;

  raise exception 'job update is not allowed for this actor' using errcode = '42501';
end
$$;
revoke execute on function public.guard_job_update() from public;
create trigger jobs_guard_update before update on jobs
  for each row execute function public.guard_job_update();

create policy applications_api_select on applications for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = applications.worker_id or (a.is_active and a.is_client and exists (
      select 1 from public.jobs j where j.id = applications.job_id and j.client_id = a.actor_id
    ))
  ));

create policy applications_api_insert on applications for insert to jeeker_app
  with check (
    applications.status = 'pending' and not applications.shortlisted
    and exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.is_worker and a.actor_id = applications.worker_id
    )
    and exists (
      select 1 from public.jobs j
      join public.offerings o on o.id = applications.offering_id and o.worker_id = applications.worker_id
        and o.category_id = j.category_id
      where j.id = applications.job_id and j.status = 'open' and j.accepting_applications
        and j.client_id <> applications.worker_id
    )
  );

create policy applications_api_update on applications for update to jeeker_app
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

create function public.guard_application_update() returns trigger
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
revoke execute on function public.guard_application_update() from public;
create trigger applications_guard_update before update on applications
  for each row execute function public.guard_application_update();

create policy ledger_entries_api_select on ledger_entries for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.admin_level in ('finance', 'super_admin'))
      or exists (
        select 1 from public.bookings b
        where b.id = ledger_entries.booking_id and a.actor_id in (b.client_id, b.worker_id)
      )
  ));

create policy ledger_entries_api_insert on ledger_entries for insert to jeeker_app
  with check ((select is_system from public.current_api_actor()));

create function public.reject_ledger_mutation() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'ledger entries are append-only' using errcode = '55000';
end
$$;
revoke execute on function public.reject_ledger_mutation() from public;
create trigger ledger_entries_append_only before update or delete or truncate on ledger_entries
  for each statement execute function public.reject_ledger_mutation();

-- migrate:down

drop trigger ledger_entries_append_only on ledger_entries;
drop trigger applications_guard_update on applications;
drop trigger jobs_guard_update on jobs;
drop trigger jobs_guard_price on jobs;
drop trigger bookings_guard_update on bookings;
drop trigger bookings_guard_insert on bookings;
drop trigger offerings_guard_update on offerings;
drop trigger users_guard_update on users;
drop function public.reject_ledger_mutation();
drop function public.guard_application_update();
drop function public.guard_job_update();
drop function public.guard_job_price();
drop function public.guard_booking_update();
drop function public.guard_booking_insert();
drop function public.guard_offering_update();
drop function if exists public.user_private_fields(uuid);
drop function public.current_user_private_fields();
drop function public.guard_user_update();

drop policy ledger_entries_api_insert on ledger_entries;
drop policy ledger_entries_api_select on ledger_entries;
drop policy applications_api_update on applications;
drop policy applications_api_insert on applications;
drop policy applications_api_select on applications;
drop policy jobs_api_update on jobs;
drop policy jobs_api_insert on jobs;
drop policy jobs_api_select on jobs;
drop policy bookings_api_update on bookings;
drop policy bookings_api_insert on bookings;
drop policy bookings_api_select on bookings;
drop policy offerings_api_update on offerings;
drop policy offerings_api_insert on offerings;
drop policy offerings_api_select on offerings;
drop policy users_api_update on users;
drop policy users_api_insert on users;
drop policy users_api_select on users;
drop function public.current_api_actor();

alter table ledger_entries disable row level security;
alter table bookings disable row level security;
alter table applications disable row level security;
alter table jobs disable row level security;
alter table offerings disable row level security;
alter table users disable row level security;

revoke all on users, categories, offerings, jobs, applications, bookings, ledger_entries
  from jeeker_app, jeeker_readonly;

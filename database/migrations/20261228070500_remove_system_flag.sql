-- migrate:up
-- Until now the setting app.system = 'on' gave any jeeker_app connection the rights of the system, so SQL
-- smuggled into a request could make an account an admin (#206). From here only app.user_id names an actor,
-- and what the system does runs as jeeker_system or in a function with one narrow job.

-- is_system stays in the result and is always false: 56 policies name the columns.
create or replace function public.current_api_actor()
returns table (
  actor_id uuid, is_client boolean, is_worker boolean,
  admin_level public.admin_level, is_active boolean, is_system boolean
)
language sql stable security definer
set search_path = pg_catalog
as $$
  with context as (select nullif(current_setting('app.user_id', true), '') as user_id)
  select u.id, u.is_client, u.is_worker, u.admin_level, u.suspended_at is null, false
  from context c
  join public.users u on u.id = case
    when c.user_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.user_id::uuid
  end
$$;

-- Sign-in and sessions. jeeker_system finds or creates the account and issues the session. jeeker_app can
-- only ask which account belongs to a session it was shown.
create function public.sign_in_by_phone(p_phone text) returns uuid
language sql volatile security definer set search_path = pg_catalog as $$
  insert into public.users (phone) values (p_phone)
    on conflict (phone) do update set phone = excluded.phone returning id
$$;

create or replace function public.sign_in_by_email(p_email text) returns uuid
language sql volatile security definer set search_path = pg_catalog as $$
  insert into public.users (email, email_verified_at) values (p_email, now())
    on conflict (email) where email_verified_at is not null
    do update set email = excluded.email returning id
$$;

create or replace function public.account_data_open(p_id uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if p_id::text is distinct from current_setting('app.user_id', true) then
    return false;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  return not exists (select 1 from public.users where id = p_id and erased_at is not null);
end
$$;

create or replace function public.create_account_session(p_id uuid, p_digest text) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  -- The lock of account_data_open(): no session appears while the account is being erased.
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  if not exists (select 1 from public.users where id = p_id and erased_at is null) then return false; end if;
  delete from public.account_sessions where user_id = p_id and expires_at <= now();
  insert into public.account_sessions (digest, user_id, expires_at)
  values (p_digest, p_id, statement_timestamp() + interval '30 days');
  return true;
end
$$;

create or replace function public.account_session_user(p_digest text) returns uuid
language sql stable security definer set search_path = pg_catalog as $$
  select s.user_id from public.account_sessions s join public.users u on u.id = s.user_id
  where s.digest = p_digest and s.expires_at > now() and u.erased_at is null
$$;

create function public.account_for_session(p_digest text)
returns table (
  id uuid, phone text, first_name text, surname text, photo_path text, is_client boolean, is_worker boolean,
  id_verified boolean, admin_level public.admin_level, suspended boolean, has_payout boolean, details_complete boolean
)
language sql stable security definer set search_path = pg_catalog as $$
  select u.id, u.phone, u.first_name, u.surname, u.photo_path, u.is_client, u.is_worker, u.id_verified, u.admin_level,
    u.suspended_at is not null, u.payout_recipient is not null,
    u.first_name is not null and u.surname is not null and u.date_of_birth is not null
  from public.users u where u.id = public.account_session_user(p_digest)
$$;

create or replace function public.begin_account_erasure(p_session text, p_request text, p_allow_start boolean default true)
returns table (state text, account_id uuid, object_paths text[], booking_scopes jsonb)
language plpgsql security definer set search_path = pg_catalog as $$
declare
  actor uuid;
  receipt public.account_erasures;
  objects text[];
  scoped_bookings jsonb;
  rated_offerings uuid[];
begin
  select * into receipt from public.account_erasures
    where session_digest = p_session and request_digest = p_request;
  if found then
    return query select case when receipt.finished_at is null then 'pending' else 'deleted' end,
      receipt.user_id, receipt.paths, receipt.bookings;
    return;
  end if;

  if p_allow_start then actor := public.account_session_user(p_session); end if;
  if actor is null then
    return query select 'signed_out'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 160));

  if public.account_session_user(p_session) is distinct from actor then
    select * into receipt from public.account_erasures
      where session_digest = p_session and request_digest = p_request;
    if found then
      return query select case when receipt.finished_at is null then 'pending' else 'deleted' end,
        receipt.user_id, receipt.paths, receipt.bookings;
    else
      return query select 'signed_out'::text, null::uuid, null::text[], null::jsonb;
    end if;
    return;
  end if;
  if exists (select 1 from public.users where id = actor and (admin_level is not null or suspended_at is not null)) then
    return query select 'forbidden'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;
  if exists (select 1 from public.bookings
       where (client_id = actor or worker_id = actor) and status in ('awaiting_payment','funded','marked_done','disputed'))
    or exists (select 1 from public.bookings b
       where (b.client_id = actor or b.worker_id = actor)
       and (exists (select 1 from public.payouts p where p.booking_id = b.id and p.status <> 'sent')
         or exists (select 1 from public.booking_refunds r where r.booking_id = b.id and r.status <> 'sent'))) then
    return query select 'blocked'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;

  select coalesce(array_agg(path), '{}') into objects
  from (
    select photo_path as path from public.users where id = actor
    union select storage_path from public.id_documents where user_id = actor
    union select storage_path from public.certificates where worker_id = actor
    union select object_path from public.booking_proof_photos where uploaded_by = actor
    union select m.file_path from public.offering_media m join public.offerings o on o.id = m.offering_id where o.worker_id = actor
    union select m.thumb_path from public.offering_media m join public.offerings o on o.id = m.offering_id where o.worker_id = actor
  ) files where path is not null;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'worker', worker_id = actor)), '[]') into scoped_bookings
    from public.bookings where client_id = actor or worker_id = actor;

  delete from public.account_sessions where user_id = actor;
  delete from public.device_tokens where user_id = actor;
  delete from public.user_settings where user_id = actor;
  delete from public.payout_accounts where user_id = actor;
  delete from public.blocks where blocker_id = actor or blocked_id = actor;
  delete from public.id_documents where user_id = actor;
  delete from public.certificates where worker_id = actor;
  delete from public.booking_proof_photos where uploaded_by = actor;
  delete from public.offering_media m using public.offerings o where o.id = m.offering_id and o.worker_id = actor;

  -- Lock before deleting, as in publish_reviews(). Hidden reviews can be published while we wait.
  -- Include offerings we will deactivate so concurrent erasures take the locks in the same order.
  perform 1 from public.offerings o
  where o.id in (
    select owned.id from public.offerings owned where owned.worker_id = actor
    union all
    select rated.id from public.reviews r
    join public.bookings b on b.id = r.booking_id and r.subject_id = b.worker_id
    join public.offerings rated on rated.worker_id = r.subject_id and rated.category_id = r.category_id
    where r.author_id = actor
  )
  order by o.id for update;

  with removed as (
    delete from public.reviews r where r.author_id = actor
    returning r.booking_id, r.subject_id, r.category_id, r.visible
  )
  select array(
    select distinct o.id from removed r
    join public.bookings b on b.id = r.booking_id and r.subject_id = b.worker_id
    join public.offerings o on o.worker_id = r.subject_id and o.category_id = r.category_id
    where r.visible
  ) into rated_offerings;

  update public.offerings o set rating_avg = (
    select avg(r.stars) from public.reviews r join public.bookings b on b.id = r.booking_id
    where r.visible and r.subject_id = o.worker_id and r.category_id = o.category_id and r.subject_id = b.worker_id
  )
  where o.id = any(rated_offerings);

  delete from public.messages where sender_id = actor;
  delete from public.notifications n where n.user_id = actor
    or exists (select 1 from public.jobs j where j.client_id = actor and n.path in ('/jobs/' || j.id, '/jobs/' || j.id || '/applicants'))
    or exists (select 1 from public.bookings b where b.client_id = actor and n.path = '/bookings/' || b.id)
    or exists (select 1 from public.applications a join public.jobs j on j.id = a.job_id
      where (a.worker_id = actor or j.client_id = actor) and n.path = '/chats/' || a.id);
  delete from public.reports where reporter_id = actor;
  delete from public.support_requests where user_id = actor;
  update public.disputes set reason = 'Account data erased', evidence = '[]' where raised_by = actor;
  update public.applications a set note = case when a.worker_id = actor then null else a.note end, shortlisted = false,
    status = case when a.status = 'pending' then 'withdrawn'::public.application_status else a.status end
    from public.jobs j where a.job_id = j.id and (a.worker_id = actor or j.client_id = actor);
  update public.jobs set title = 'Erased', description = '', address = '', area = null, location = 'SRID=4326;POINT(0 0)',
    accepting_applications = false,
    -- Settled jobs keep their status so job history agrees with the ledger.
    status = case when status in ('open', 'in_review') then 'cancelled'::public.job_status else status end
    where client_id = actor;
  update public.offerings set base_location = 'SRID=4326;POINT(0 0)', availability = '{}', is_active = false
    where worker_id = actor;
  update public.users set phone = 'erased:' || actor, first_name = null, surname = null, date_of_birth = null,
    photo_path = null, is_client = false, is_worker = false, id_verified = false, payout_recipient = null,
    suspended_at = statement_timestamp(), erased_at = statement_timestamp() where id = actor;

  insert into public.account_erasures (user_id, session_digest, request_digest, paths, bookings)
  values (actor, p_session, p_request, objects, scoped_bookings);
  return query select 'pending'::text, actor, objects, scoped_bookings;
end
$$;

create or replace function public.pending_account_erasures() returns table (account_id uuid, object_paths text[], booking_scopes jsonb)
language sql volatile security definer set search_path = pg_catalog as $$
  delete from public.account_erasures where finished_at < now() - interval '1 day';
  with batch as (
    select user_id from public.account_erasures where finished_at is null
    order by attempted_at nulls first, started_at, user_id limit 25 for update skip locked
  )
  update public.account_erasures e set attempted_at = statement_timestamp()
    from batch where e.user_id = batch.user_id
  returning e.user_id, e.paths, e.bookings
$$;

create or replace function public.finish_account_erasure(p_id uuid) returns void
language sql volatile security definer set search_path = pg_catalog as $$
  update public.account_erasures set paths = '{}', bookings = '[]', finished_at = statement_timestamp()
  where user_id = p_id and finished_at is null
$$;

revoke execute on function public.sign_in_by_phone(text), public.sign_in_by_email(text),
  public.create_account_session(uuid,text), public.account_session_user(text), public.account_for_session(text),
  public.begin_account_erasure(text,text,boolean), public.pending_account_erasures(),
  public.finish_account_erasure(uuid) from public, jeeker_app;
grant execute on function public.sign_in_by_phone(text), public.sign_in_by_email(text),
  public.create_account_session(uuid,text), public.begin_account_erasure(text,text,boolean),
  public.pending_account_erasures(), public.finish_account_erasure(uuid) to jeeker_system;
grant execute on function public.account_for_session(text) to jeeker_app;

-- What a request needs from rows that its own policies hide, one narrow function each.
create function public.my_application_jobs()
returns table (id uuid, title text, starts_at timestamptz, area text)
language sql stable security definer set search_path = pg_catalog as $$
  select j.id, j.title, j.starts_at, j.area
  from public.current_api_actor() actor
  join public.applications a on a.worker_id = actor.actor_id
  join public.jobs j on j.id = a.job_id
  where actor.is_active
$$;

create function public.release_device_token(p_token text) returns void
language plpgsql security definer set search_path = pg_catalog as $$
begin
  -- Serialize claims for this token even while there is no row to lock.
  perform pg_advisory_xact_lock(hashtextextended(p_token, 0));
  delete from public.device_tokens d using public.current_api_actor() a
  where a.is_active and d.token = p_token and d.user_id <> a.actor_id;
end
$$;

revoke execute on function public.my_application_jobs(), public.release_device_token(text) from public;
grant execute on function public.my_application_jobs(), public.release_device_token(text) to jeeker_app;

grant select (user_id, token), delete on public.device_tokens to jeeker_system;
create policy device_tokens_system_select on public.device_tokens for select to jeeker_system using (true);
create policy device_tokens_system_delete on public.device_tokens for delete to jeeker_system using (true);

create or replace function public.user_email_verified(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.email_verified_at is not null
      and a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or (exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      )))
  )
$$;

create or replace function public.user_has_phone(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.phone is not null
      and a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      ))
  )
$$;

drop function public.user_private_fields(uuid);

create or replace function public.guard_user_update() returns trigger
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

  if actor.actor_id = old.id then
    -- The owner sets the date of birth once, with the first details.
    if new.id_verified is distinct from old.id_verified
      or new.suspended_at is distinct from old.suspended_at
      or new.admin_level is distinct from old.admin_level
      or new.payout_recipient is distinct from old.payout_recipient
      or (old.date_of_birth is not null and new.date_of_birth is distinct from old.date_of_birth)
      or new.country is distinct from old.country then
      raise exception 'account edits cannot change protected fields' using errcode = '42501';
    end if;
  elsif (to_jsonb(new) - 'id_verified') is distinct from (to_jsonb(old) - 'id_verified') then
    -- Moderators can verify. Suspension and admin levels only go through set_user_suspended() and set_admin_level().
    raise exception 'admin account updates are limited to assigned actions' using errcode = '42501';
  end if;

  return new;
end
$$;

create or replace function public.guard_offering_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;
  if (new.jobs_completed, new.rating_avg, new.cancellations)
      is distinct from (old.jobs_completed, old.rating_avg, old.cancellations) then
    raise exception 'offering statistics are not set by requests' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function public.guard_job_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  -- Staff change the status and nothing else: release or remove a held job, or remove an open job
  -- without a live booking.
  if actor.admin_level in ('moderator', 'super_admin')
    and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status')
    and (
      (old.status = 'in_review' and new.status in ('open', 'cancelled'))
      or (old.status = 'open' and new.status = 'cancelled' and not exists (
        select 1 from public.bookings b where b.job_id = old.id and b.status not in ('cancelled', 'refunded')
      ))
    ) then
    return new;
  end if;

  if actor.actor_id = old.client_id and (
    new.status = old.status or (old.status = 'open' and new.status = 'cancelled')
  ) then
    return new;
  end if;

  raise exception 'job update is not allowed for this actor' using errcode = '42501';
end
$$;

alter policy users_api_select on public.users
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id = users.id or a.is_active
  ));
alter policy users_api_update on public.users
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (a.actor_id = users.id or a.admin_level in ('moderator', 'super_admin'))
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (a.actor_id = users.id or a.admin_level in ('moderator', 'super_admin'))
  ));
alter policy offerings_api_select on public.offerings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active or a.actor_id = offerings.worker_id
  ));
alter policy offerings_api_insert on public.offerings
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = offerings.worker_id
      and offerings.jobs_completed = 0 and offerings.rating_avg is null and offerings.cancellations = 0
  ));
alter policy offerings_api_update on public.offerings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = offerings.worker_id
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = offerings.worker_id
  ));
alter policy jobs_api_select on public.jobs using (exists (
  select 1 from public.current_api_actor() a
  where a.actor_id = jobs.client_id or (a.is_active and (
    (jobs.status = 'open' and (exists (
      select 1 from public.users c where c.id = jobs.client_id and c.suspended_at is null
    ) or exists (
      select 1 from public.bookings b
      where b.job_id = jobs.id and b.worker_id = a.actor_id and b.status = 'awaiting_payment'
    )))
    or a.admin_level is not null
    or exists (
      select 1 from public.bookings b
      where b.job_id = jobs.id and b.worker_id = a.actor_id and b.funded_at is not null
        and b.status in ('funded', 'marked_done', 'completed', 'disputed')
    )
  ))
));
alter policy jobs_api_update on public.jobs
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (a.actor_id = jobs.client_id or a.admin_level in ('moderator', 'super_admin'))
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and (a.actor_id = jobs.client_id or a.admin_level in ('moderator', 'super_admin'))
  ));
alter policy messages_api_select on public.messages
  using (exists (select 1 from public.chat_thread(messages.application_id)));
alter policy offering_media_api_select on public.offering_media
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active or exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    )
  ));
alter policy offering_media_api_insert on public.offering_media
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    )
  ));
alter policy offering_media_api_delete on public.offering_media
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    )
  ));
alter policy device_tokens_api_select on public.device_tokens
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id = device_tokens.user_id
  ));
alter policy device_tokens_api_delete on public.device_tokens
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id = device_tokens.user_id
  ));
drop policy users_api_insert on public.users;

-- Nothing the API runs as jeeker_app writes these. The category of a job or an offering cannot change: an
-- offering would take its rating along.
revoke insert (id, phone, first_name, surname, photo_path, date_of_birth, country, is_client, is_worker, id_verified,
  payout_recipient, admin_level, suspended_at, created_at, erased_at) on public.users from jeeker_app;
revoke update (phone, country, payout_recipient, admin_level, suspended_at) on public.users from jeeker_app;
revoke update (category_id, jobs_completed, rating_avg, cancellations) on public.offerings from jeeker_app;
revoke update (category_id) on public.jobs from jeeker_app;

-- migrate:down
grant insert (id, phone, first_name, surname, photo_path, date_of_birth, country, is_client, is_worker, id_verified,
  payout_recipient, admin_level, suspended_at, created_at, erased_at) on public.users to jeeker_app;
grant update (phone, country, payout_recipient, admin_level, suspended_at) on public.users to jeeker_app;
grant update (category_id, jobs_completed, rating_avg, cancellations) on public.offerings to jeeker_app;
grant update (category_id) on public.jobs to jeeker_app;

drop policy device_tokens_system_delete on public.device_tokens;
drop policy device_tokens_system_select on public.device_tokens;
revoke select (user_id, token), delete on public.device_tokens from jeeker_system;
drop function public.release_device_token(text), public.my_application_jobs(), public.account_for_session(text),
  public.sign_in_by_phone(text);

create or replace function public.current_api_actor()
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

create or replace function public.account_data_open(p_id uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select is_system from public.current_api_actor()) is not true
    and p_id::text is distinct from current_setting('app.user_id', true) then
    return false;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  return not exists (select 1 from public.users where id = p_id and erased_at is not null);
end
$$;

create or replace function public.account_session_user(p_digest text) returns uuid
language sql stable security definer set search_path = pg_catalog as $$
  select s.user_id from public.account_sessions s join public.users u on u.id = s.user_id
  where (select is_system from public.current_api_actor())
    and s.digest = p_digest and s.expires_at > now() and u.erased_at is null
$$;

create or replace function public.create_account_session(p_id uuid, p_digest text) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select is_system from public.current_api_actor()) is not true
    or not public.account_data_open(p_id) then return false; end if;
  delete from public.account_sessions where user_id = p_id and expires_at <= now();
  insert into public.account_sessions (digest, user_id, expires_at)
  values (p_digest, p_id, statement_timestamp() + interval '30 days');
  return true;
end
$$;

create or replace function public.begin_account_erasure(p_session text, p_request text, p_allow_start boolean default true)
returns table (state text, account_id uuid, object_paths text[], booking_scopes jsonb)
language plpgsql security definer set search_path = pg_catalog as $$
declare
  actor uuid;
  receipt public.account_erasures;
  objects text[];
  scoped_bookings jsonb;
  rated_offerings uuid[];
begin
  if (select is_system from public.current_api_actor()) is not true then
    return query select 'signed_out'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;

  select * into receipt from public.account_erasures
    where session_digest = p_session and request_digest = p_request;
  if found then
    return query select case when receipt.finished_at is null then 'pending' else 'deleted' end,
      receipt.user_id, receipt.paths, receipt.bookings;
    return;
  end if;

  if p_allow_start then actor := public.account_session_user(p_session); end if;
  if actor is null then
    return query select 'signed_out'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 160));

  if public.account_session_user(p_session) is distinct from actor then
    select * into receipt from public.account_erasures
      where session_digest = p_session and request_digest = p_request;
    if found then
      return query select case when receipt.finished_at is null then 'pending' else 'deleted' end,
        receipt.user_id, receipt.paths, receipt.bookings;
    else
      return query select 'signed_out'::text, null::uuid, null::text[], null::jsonb;
    end if;
    return;
  end if;
  if exists (select 1 from public.users where id = actor and (admin_level is not null or suspended_at is not null)) then
    return query select 'forbidden'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;
  if exists (select 1 from public.bookings
       where (client_id = actor or worker_id = actor) and status in ('awaiting_payment','funded','marked_done','disputed'))
    or exists (select 1 from public.bookings b
       where (b.client_id = actor or b.worker_id = actor)
       and (exists (select 1 from public.payouts p where p.booking_id = b.id and p.status <> 'sent')
         or exists (select 1 from public.booking_refunds r where r.booking_id = b.id and r.status <> 'sent'))) then
    return query select 'blocked'::text, null::uuid, null::text[], null::jsonb;
    return;
  end if;

  select coalesce(array_agg(path), '{}') into objects
  from (
    select photo_path as path from public.users where id = actor
    union select storage_path from public.id_documents where user_id = actor
    union select storage_path from public.certificates where worker_id = actor
    union select object_path from public.booking_proof_photos where uploaded_by = actor
    union select m.file_path from public.offering_media m join public.offerings o on o.id = m.offering_id where o.worker_id = actor
    union select m.thumb_path from public.offering_media m join public.offerings o on o.id = m.offering_id where o.worker_id = actor
  ) files where path is not null;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'worker', worker_id = actor)), '[]') into scoped_bookings
    from public.bookings where client_id = actor or worker_id = actor;

  delete from public.account_sessions where user_id = actor;
  delete from public.device_tokens where user_id = actor;
  delete from public.user_settings where user_id = actor;
  delete from public.payout_accounts where user_id = actor;
  delete from public.blocks where blocker_id = actor or blocked_id = actor;
  delete from public.id_documents where user_id = actor;
  delete from public.certificates where worker_id = actor;
  delete from public.booking_proof_photos where uploaded_by = actor;
  delete from public.offering_media m using public.offerings o where o.id = m.offering_id and o.worker_id = actor;

  -- Lock before deleting, as in publish_reviews(). Hidden reviews can be published while we wait.
  -- Include offerings we will deactivate so concurrent erasures take the locks in the same order.
  perform 1 from public.offerings o
  where o.id in (
    select owned.id from public.offerings owned where owned.worker_id = actor
    union all
    select rated.id from public.reviews r
    join public.bookings b on b.id = r.booking_id and r.subject_id = b.worker_id
    join public.offerings rated on rated.worker_id = r.subject_id and rated.category_id = r.category_id
    where r.author_id = actor
  )
  order by o.id for update;

  with removed as (
    delete from public.reviews r where r.author_id = actor
    returning r.booking_id, r.subject_id, r.category_id, r.visible
  )
  select array(
    select distinct o.id from removed r
    join public.bookings b on b.id = r.booking_id and r.subject_id = b.worker_id
    join public.offerings o on o.worker_id = r.subject_id and o.category_id = r.category_id
    where r.visible
  ) into rated_offerings;

  update public.offerings o set rating_avg = (
    select avg(r.stars) from public.reviews r join public.bookings b on b.id = r.booking_id
    where r.visible and r.subject_id = o.worker_id and r.category_id = o.category_id and r.subject_id = b.worker_id
  )
  where o.id = any(rated_offerings);

  delete from public.messages where sender_id = actor;
  delete from public.notifications n where n.user_id = actor
    or exists (select 1 from public.jobs j where j.client_id = actor and n.path in ('/jobs/' || j.id, '/jobs/' || j.id || '/applicants'))
    or exists (select 1 from public.bookings b where b.client_id = actor and n.path = '/bookings/' || b.id)
    or exists (select 1 from public.applications a join public.jobs j on j.id = a.job_id
      where (a.worker_id = actor or j.client_id = actor) and n.path = '/chats/' || a.id);
  delete from public.reports where reporter_id = actor;
  delete from public.support_requests where user_id = actor;
  update public.disputes set reason = 'Account data erased', evidence = '[]' where raised_by = actor;
  update public.applications a set note = case when a.worker_id = actor then null else a.note end, shortlisted = false,
    status = case when a.status = 'pending' then 'withdrawn'::public.application_status else a.status end
    from public.jobs j where a.job_id = j.id and (a.worker_id = actor or j.client_id = actor);
  update public.jobs set title = 'Erased', description = '', address = '', area = null, location = 'SRID=4326;POINT(0 0)',
    accepting_applications = false,
    -- Settled jobs keep their status so job history agrees with the ledger.
    status = case when status in ('open', 'in_review') then 'cancelled'::public.job_status else status end
    where client_id = actor;
  update public.offerings set base_location = 'SRID=4326;POINT(0 0)', availability = '{}', is_active = false
    where worker_id = actor;
  update public.users set phone = 'erased:' || actor, first_name = null, surname = null, date_of_birth = null,
    photo_path = null, is_client = false, is_worker = false, id_verified = false, payout_recipient = null,
    suspended_at = statement_timestamp(), erased_at = statement_timestamp() where id = actor;

  insert into public.account_erasures (user_id, session_digest, request_digest, paths, bookings)
  values (actor, p_session, p_request, objects, scoped_bookings);
  return query select 'pending'::text, actor, objects, scoped_bookings;
end
$$;

create or replace function public.pending_account_erasures() returns table (account_id uuid, object_paths text[], booking_scopes jsonb)
language sql volatile security definer set search_path = pg_catalog as $$
  delete from public.account_erasures where finished_at < now() - interval '1 day'
    and (select is_system from public.current_api_actor());
  with batch as (
    select user_id from public.account_erasures where finished_at is null
      and (select is_system from public.current_api_actor())
    order by attempted_at nulls first, started_at, user_id limit 25 for update skip locked
  )
  update public.account_erasures e set attempted_at = statement_timestamp()
    from batch where e.user_id = batch.user_id
  returning e.user_id, e.paths, e.bookings
$$;

create or replace function public.finish_account_erasure(p_id uuid) returns void
language sql volatile security definer set search_path = pg_catalog as $$
  update public.account_erasures set paths = '{}', bookings = '[]', finished_at = statement_timestamp()
  where user_id = p_id and finished_at is null and (select is_system from public.current_api_actor())
$$;

create or replace function public.sign_in_by_email(p_email text) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog' as $$
declare
  account_id uuid;
begin
  if (select is_system from public.current_api_actor()) is not true then return null; end if;
  insert into public.users (email, email_verified_at) values (p_email, now())
    on conflict (email) where email_verified_at is not null
    do update set email = excluded.email returning id into account_id;
  return account_id;
end
$$;

create or replace function public.user_email_verified(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.email_verified_at is not null
      and (a.is_system or (a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or (exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      )))))
  )
$$;

create or replace function public.user_has_phone(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.phone is not null
      and (a.is_system or (a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      ))))
  )
$$;

create or replace function public.guard_user_update() returns trigger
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
    -- Moderators can verify. Suspension only goes through public.set_user_suspended(). Super admins can also assign admin levels.
    if (to_jsonb(new) - array['id_verified', 'admin_level'])
         is distinct from (to_jsonb(old) - array['id_verified', 'admin_level'])
      or (actor.admin_level <> 'super_admin' and new.admin_level is distinct from old.admin_level) then
      raise exception 'admin account updates are limited to assigned actions' using errcode = '42501';
    end if;
  end if;

  return new;
end
$$;

create or replace function public.guard_offering_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;
  if (new.jobs_completed, new.rating_avg, new.cancellations)
      is distinct from (old.jobs_completed, old.rating_avg, old.cancellations)
    and (select is_system from public.current_api_actor()) is not true then
    raise exception 'offering statistics require system context' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function public.guard_job_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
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

  -- Staff change the status and nothing else: release or remove a held job, or remove an open job
  -- without a live booking.
  if actor.admin_level in ('moderator', 'super_admin')
    and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status')
    and (
      (old.status = 'in_review' and new.status in ('open', 'cancelled'))
      or (old.status = 'open' and new.status = 'cancelled' and not exists (
        select 1 from public.bookings b where b.job_id = old.id and b.status not in ('cancelled', 'refunded')
      ))
    ) then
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

revoke execute on function public.user_private_fields(uuid) from public, jeeker_readonly;
revoke execute on function public.sign_in_by_email(text), public.create_account_session(uuid,text),
  public.begin_account_erasure(text,text,boolean), public.pending_account_erasures(),
  public.finish_account_erasure(uuid) from jeeker_system;
grant execute on function public.user_private_fields(uuid), public.sign_in_by_email(text),
  public.create_account_session(uuid,text), public.account_session_user(text),
  public.begin_account_erasure(text,text,boolean), public.pending_account_erasures(),
  public.finish_account_erasure(uuid) to jeeker_app;

create policy users_api_insert on public.users for insert to jeeker_app
  with check ((select is_system from public.current_api_actor()));
alter policy users_api_select on public.users
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = users.id or a.is_active
  ));
alter policy users_api_update on public.users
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
alter policy offerings_api_select on public.offerings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.is_active or a.actor_id = offerings.worker_id
  ));
alter policy offerings_api_insert on public.offerings
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and a.actor_id = offerings.worker_id
      and offerings.jobs_completed = 0 and offerings.rating_avg is null and offerings.cancellations = 0)
  ));
alter policy offerings_api_update on public.offerings
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and a.actor_id = offerings.worker_id)
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and a.actor_id = offerings.worker_id)
  ));
alter policy jobs_api_select on public.jobs using (exists (
  select 1 from public.current_api_actor() a
  where a.is_system or a.actor_id = jobs.client_id or (a.is_active and (
    (jobs.status = 'open' and (exists (
      select 1 from public.users c where c.id = jobs.client_id and c.suspended_at is null
    ) or exists (
      select 1 from public.bookings b
      where b.job_id = jobs.id and b.worker_id = a.actor_id and b.status = 'awaiting_payment'
    )))
    or a.admin_level is not null
    or exists (
      select 1 from public.bookings b
      where b.job_id = jobs.id and b.worker_id = a.actor_id and b.funded_at is not null
        and b.status in ('funded', 'marked_done', 'completed', 'disputed')
    )
  ))
));
alter policy jobs_api_update on public.jobs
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
alter policy messages_api_select on public.messages
  using (
    (select is_system from public.current_api_actor())
    or exists (select 1 from public.chat_thread(messages.application_id))
  );
alter policy offering_media_api_select on public.offering_media
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.is_active or exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    )
  ));
alter policy offering_media_api_insert on public.offering_media
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    ))
  ));
alter policy offering_media_api_delete on public.offering_media
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    ))
  ));
alter policy device_tokens_api_select on public.device_tokens
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = device_tokens.user_id
  ));
alter policy device_tokens_api_delete on public.device_tokens
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = device_tokens.user_id
  ));

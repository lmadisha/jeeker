-- migrate:up
alter table public.users add column erased_at timestamptz;

-- Nobody can read either table directly. Definer helpers check request context.
create table public.account_sessions (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  user_id uuid not null references public.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index account_sessions_user on public.account_sessions (user_id);
alter table public.account_sessions enable row level security;

create table public.account_erasures (
  user_id uuid primary key references public.users(id) on delete cascade,
  session_digest text not null unique,
  request_digest text not null,
  paths text[] not null default '{}',
  bookings jsonb not null default '[]',
  started_at timestamptz not null default statement_timestamp(),
  attempted_at timestamptz,
  finished_at timestamptz
);
alter table public.account_erasures enable row level security;

-- Ordinary request transactions hold this shared fence through their last side effect.
create function public.account_data_open(p_id uuid) returns boolean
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

-- A client's hire must share the same fence for the other participant.
create function public.guard_booking_erasure() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(least(new.client_id, new.worker_id)::text, 160));
  perform pg_advisory_xact_lock_shared(hashtextextended(greatest(new.client_id, new.worker_id)::text, 160));
  if exists (select 1 from public.users where id in (new.client_id, new.worker_id) and erased_at is not null) then
    raise exception 'booking participant is unavailable' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger bookings_guard_erasure before insert on public.bookings
  for each row when (current_user = 'jeeker_app') execute function public.guard_booking_erasure();

create function public.create_account_session(p_id uuid, p_digest text) returns boolean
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

create function public.account_session_user(p_digest text) returns uuid
language sql stable security definer set search_path = pg_catalog as $$
  select s.user_id from public.account_sessions s join public.users u on u.id = s.user_id
  where (select is_system from public.current_api_actor())
    and s.digest = p_digest and s.expires_at > now() and u.erased_at is null
$$;

create function public.begin_account_erasure(p_session text, p_request text, p_allow_start boolean default true)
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

create function public.pending_account_erasures() returns table (account_id uuid, object_paths text[], booking_scopes jsonb)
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

create function public.finish_account_erasure(p_id uuid) returns void
language sql volatile security definer set search_path = pg_catalog as $$
  update public.account_erasures set paths = '{}', bookings = '[]', finished_at = statement_timestamp()
  where user_id = p_id and finished_at is null and (select is_system from public.current_api_actor())
$$;

revoke execute on function public.account_data_open(uuid), public.guard_booking_erasure(),
  public.create_account_session(uuid,text), public.account_session_user(text), public.begin_account_erasure(text,text,boolean),
  public.pending_account_erasures(), public.finish_account_erasure(uuid) from public;
grant execute on function public.account_data_open(uuid), public.create_account_session(uuid,text),
  public.account_session_user(text), public.begin_account_erasure(text,text,boolean),
  public.pending_account_erasures(), public.finish_account_erasure(uuid) to jeeker_app;

-- migrate:down
drop function public.finish_account_erasure(uuid);
drop function public.pending_account_erasures();
drop function public.begin_account_erasure(text,text,boolean);
drop function public.account_session_user(text);
drop function public.create_account_session(uuid,text);
drop trigger bookings_guard_erasure on public.bookings;
drop function public.guard_booking_erasure();
drop function public.account_data_open(uuid);
drop table public.account_erasures;
drop table public.account_sessions;
alter table public.users drop column erased_at;

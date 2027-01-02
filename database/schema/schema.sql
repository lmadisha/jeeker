\restrict dbmate

-- Dumped from database version 16.15 (Debian 16.15-1.pgdg11+2)
-- Dumped by pg_dump version 16.16 (Debian 16.16-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: tiger; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA tiger;


--
-- Name: tiger_data; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA tiger_data;


--
-- Name: topology; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA topology;


--
-- Name: SCHEMA topology; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA topology IS 'PostGIS Topology schema';


--
-- Name: fuzzystrmatch; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS fuzzystrmatch WITH SCHEMA public;


--
-- Name: EXTENSION fuzzystrmatch; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION fuzzystrmatch IS 'determine similarities and distance between strings';


--
-- Name: postgis; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA public;


--
-- Name: EXTENSION postgis; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION postgis IS 'PostGIS geometry and geography spatial types and functions';


--
-- Name: postgis_tiger_geocoder; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS postgis_tiger_geocoder WITH SCHEMA tiger;


--
-- Name: EXTENSION postgis_tiger_geocoder; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION postgis_tiger_geocoder IS 'PostGIS tiger geocoder and reverse geocoder';


--
-- Name: postgis_topology; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS postgis_topology WITH SCHEMA topology;


--
-- Name: EXTENSION postgis_topology; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION postgis_topology IS 'PostGIS topology spatial types and functions';


--
-- Name: admin_level; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.admin_level AS ENUM (
    'support',
    'moderator',
    'finance',
    'super_admin'
);


--
-- Name: application_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.application_status AS ENUM (
    'pending',
    'hired',
    'rejected',
    'withdrawn',
    'closed'
);


--
-- Name: booking_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.booking_status AS ENUM (
    'awaiting_payment',
    'funded',
    'marked_done',
    'completed',
    'disputed',
    'refunded',
    'cancelled'
);


--
-- Name: certificate_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.certificate_status AS ENUM (
    'pending',
    'approved',
    'rejected'
);


--
-- Name: dispute_decision; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.dispute_decision AS ENUM (
    'release',
    'refund',
    'split'
);


--
-- Name: dispute_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.dispute_status AS ENUM (
    'open',
    'resolved'
);


--
-- Name: id_document_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.id_document_status AS ENUM (
    'pending',
    'approved',
    'rejected'
);


--
-- Name: job_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.job_status AS ENUM (
    'in_review',
    'open',
    'filled',
    'completed',
    'cancelled',
    'expired'
);


--
-- Name: ledger_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.ledger_type AS ENUM (
    'hold',
    'release',
    'fee',
    'refund'
);


--
-- Name: report_reason; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.report_reason AS ENUM (
    'harassment',
    'scam_or_fraud',
    'unsafe',
    'inappropriate_content',
    'no_show',
    'other'
);


--
-- Name: report_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.report_status AS ENUM (
    'open',
    'closed',
    'actioned',
    'dismissed'
);


--
-- Name: account_data_open(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.account_data_open(p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if p_id is null or p_id is distinct from (select actor_id from public.current_api_actor()) then
    raise exception 'the current user has no valid proof' using errcode = 'JK007';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  return not exists (select 1 from public.users where id = p_id and erased_at is not null);
end
$$;


--
-- Name: account_for_session(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.account_for_session(p_digest text) RETURNS TABLE(id uuid, phone text, first_name text, surname text, photo_path text, is_client boolean, is_worker boolean, id_verified boolean, admin_level public.admin_level, suspended boolean, has_payout boolean, details_complete boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select u.id, u.phone, u.first_name, u.surname, u.photo_path, u.is_client, u.is_worker, u.id_verified, u.admin_level,
    u.suspended_at is not null, u.payout_recipient is not null,
    u.first_name is not null and u.surname is not null and u.date_of_birth is not null
  from public.users u where u.id = public.account_session_user(p_digest)
$$;


--
-- Name: account_session_user(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.account_session_user(p_digest text) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select s.user_id from public.account_sessions s join public.users u on u.id = s.user_id
  where s.digest = p_digest and s.expires_at > now() and u.erased_at is null
$$;


--
-- Name: add_sign_in_provider(text, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.add_sign_in_provider(p_session text, p_provider text, p_subject text, p_issued_at timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  account uuid;
begin
  select user_id into account from public.account_sessions where digest = p_session;
  -- The lock that account deletion takes, so that a deleted account gets no identity.
  perform pg_advisory_xact_lock_shared(hashtextextended(account::text, 160));
  -- Only right after a sign-in: a session that somebody left open must not become a lasting way in.
  perform 1 from public.users u join public.account_sessions s on s.user_id = u.id
  where s.digest = p_session and s.expires_at > now() and s.provider is null
    and s.created_at > now() - interval '15 minutes' and s.created_at >= p_issued_at
    and u.erased_at is null and u.suspended_at is null and u.admin_level is null for share of u;
  if not found then return false; end if;
  insert into public.auth_identities (provider, subject, user_id) values (p_provider, p_subject, account)
  on conflict do nothing;
  return exists (select 1 from public.auth_identities
    where provider = p_provider and subject = p_subject and user_id = account);
end
$$;


--
-- Name: admin_find_users(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_find_users(p_id uuid, p_phone text, p_name text) RETURNS TABLE(id uuid, first_name text, surname text, phone text, is_client boolean, is_worker boolean, id_verified boolean, admin_level public.admin_level, suspended_at timestamp with time zone, created_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER ROWS 20
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select u.id, u.first_name, u.surname, u.phone, u.is_client, u.is_worker, u.id_verified,
    u.admin_level, u.suspended_at, u.created_at
  from public.users u
  where exists (select from public.current_api_actor() a where a.is_active and a.admin_level is not null)
    and u.id = any (array(
      select p_id
      union all select id from public.users where phone = p_phone and p_phone <> ''
      union all (select id from public.users where p_name <> ''
        and (starts_with(lower(first_name), lower(p_name)) or starts_with(lower(surname), lower(p_name)))
        order by first_name nulls last, id limit 20)))
  order by u.first_name nulls last, u.id
  limit 20
$$;


--
-- Name: admin_open_reports(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_open_reports() RETURNS TABLE(id uuid, reason public.report_reason, details text, created_at timestamp with time zone, reporter_first_name text, target_user_id uuid, target_user_first_name text, target_job_id uuid, target_job_title text, open_for_target bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select q.id, q.reason, q.details, q.created_at, ru.first_name, q.target_user_id, tu.first_name,
         q.target_job_id, j.title, q.open_for_target
  from (
    select r.*, count(*) over (partition by r.target_user_id, r.target_job_id) as open_for_target
    from public.reports r where r.status = 'open'
  ) q
  cross join public.current_api_actor() a
  join public.users ru on ru.id = q.reporter_id
  left join public.users tu on tu.id = q.target_user_id
  left join public.jobs j on j.id = q.target_job_id
  where a.is_active and a.admin_level in ('moderator', 'super_admin')
    and q.reporter_id <> a.actor_id
    and q.target_user_id is distinct from a.actor_id
    and j.client_id is distinct from a.actor_id
  order by q.created_at, q.id
  limit 100
$$;


--
-- Name: admin_pending_certificate_count(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_pending_certificate_count() RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select case when (select is_active and admin_level is not null from public.current_api_actor())
    then (select count(*) from public.certificates where status = 'pending') end
$$;


--
-- Name: admin_pending_id_document_count(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_pending_id_document_count() RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select case when (select is_active and admin_level is not null from public.current_api_actor())
    then (select count(*) from public.id_documents where status = 'pending') end
$$;


--
-- Name: admin_user_history(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_user_history(p_target uuid) RETURNS TABLE(jobs_posted bigint, bookings_as_client bigint, bookings_as_worker bigint, completed_bookings bigint, open_disputes bigint, reports_against bigint, has_payout_account boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select
    (select count(*) from public.jobs where client_id = p_target),
    (select count(*) from public.bookings where client_id = p_target),
    (select count(*) from public.bookings where worker_id = p_target),
    (select count(*) from public.bookings
      where status = 'completed' and p_target in (client_id, worker_id)),
    (select count(*) from public.disputes d join public.bookings b on b.id = d.booking_id
      where d.status = 'open' and p_target in (b.client_id, b.worker_id)),
    (select count(*) from public.reports where target_user_id = p_target),
    coalesce((select payout_recipient is not null from public.users where id = p_target), false)
  where exists (
    select 1 from public.current_api_actor() a where a.is_active and a.admin_level is not null
  )
$$;


--
-- Name: begin_account_erasure(text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.begin_account_erasure(p_session text, p_request text, p_allow_start boolean DEFAULT true) RETURNS TABLE(state text, account_id uuid, object_paths text[], booking_scopes jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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
         or exists (select 1 from public.booking_refunds r where r.booking_id = b.id and r.status <> 'sent')
         or exists (select 1 from public.unmatched_charges u where u.booking_id = b.id and b.client_id = actor and u.status <> 'sent'))) then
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


--
-- Name: booking_auto_release_hours(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.booking_auto_release_hours() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select auto_release_hours from public.money_config;
$$;


--
-- Name: booking_contact_phone(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.booking_contact_phone(p_booking_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select u.phone
  from public.bookings b
  cross join public.current_api_actor() a
  join public.users u on u.id = case a.actor_id when b.client_id then b.worker_id when b.worker_id then b.client_id end
  where b.id = p_booking_id and a.is_active
    and b.funded_at is not null and b.status in ('funded', 'marked_done', 'completed', 'disputed')
    and u.erased_at is null
$$;


--
-- Name: booking_payment_window_minutes(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.booking_payment_window_minutes() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select payment_window_minutes from public.money_config;
$$;


--
-- Name: booking_payout_status(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.booking_payout_status(booking_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
  select p.status
  from public.payouts p
  join public.bookings b on b.id = p.booking_id
  join public.current_api_actor() a on a.actor_id = b.worker_id and a.is_active
  where p.booking_id = $1;
$_$;


--
-- Name: can_notify(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_notify(p_user uuid, p_kind text, p_path text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
  select
    (p_kind = 'message' and exists (
      select 1
      from public.current_api_actor() actor
      join public.applications a
        on a.id = (regexp_match(p_path, '^/chats/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$'))[1]::uuid
      join public.jobs j on j.id = a.job_id
      where actor.is_active and a.status in ('pending', 'hired')
        and ((actor.actor_id = a.worker_id and p_user = j.client_id)
          or (actor.actor_id = j.client_id and p_user = a.worker_id))
    ))
    or (p_kind = 'application' and exists (
      select 1
      from public.current_api_actor() actor
      join public.jobs j
        on j.id = (regexp_match(p_path, '^/jobs/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/applicants$'))[1]::uuid
      join public.applications a on a.job_id = j.id and a.worker_id = actor.actor_id
      where actor.is_active and a.status in ('pending', 'hired') and p_user = j.client_id
    ))
    or (p_kind = 'hire' and exists (
      select 1
      from public.current_api_actor() actor
      join public.bookings b
        on b.id = (regexp_match(p_path, '^/bookings/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$'))[1]::uuid
      join public.applications a on a.id = b.application_id
      where actor.is_active and a.status in ('pending', 'hired')
        and actor.actor_id = b.client_id and p_user = b.worker_id
    ))
$_$;


--
-- Name: can_notify_certificate(uuid, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_notify_certificate(p_user uuid, p_kind text, p_path text, p_params jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select p_kind in ('certificate_approved', 'certificate_rejected')
    and p_path = '/certificates'
    and jsonb_typeof(p_params) = 'object' and p_params ? 'certificateId' and p_params - 'certificateId' = '{}'::jsonb
    and exists (
      select 1
      from public.current_api_actor() actor
      join public.certificates c on c.id::text = p_params->>'certificateId'
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and c.worker_id = p_user and c.worker_id <> actor.actor_id
        and c.decided_by = actor.actor_id
        and c.status::text = case p_kind when 'certificate_approved' then 'approved' else 'rejected' end
        -- The actor's own audit row for this outcome, written in this decision (within 5 minutes).
        and exists (
          select 1 from public.audit_log l
          where l.actor_id = actor.actor_id and l.target_type = 'certificate' and l.target_id = c.id
            and l.action = case p_kind when 'certificate_approved' then 'certificate.approve' else 'certificate.reject' end
            and l.created_at > statement_timestamp() - interval '5 minutes'
        )
        -- Once per decision is enforced by notifications_one_certificate_decision.
    )
$$;


--
-- Name: can_notify_id_document(uuid, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_notify_id_document(p_user uuid, p_kind text, p_path text, p_params jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select p_kind in ('id_document_approved', 'id_document_rejected')
    and p_path = '/verify-id' and p_params = '{}'::jsonb
    and exists (
      select 1
      from public.current_api_actor() actor
      join lateral (
        select d.status, d.decided_by, d.decided_at from public.id_documents d
        where d.user_id = p_user order by d.created_at desc, d.id desc limit 1
      ) latest on true
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and latest.decided_by = actor.actor_id
        and latest.status::text = case p_kind when 'id_document_approved' then 'approved' else 'rejected' end
        -- One notice per decision: no replay or spam.
        and not exists (
          select 1 from public.notifications n
          where n.user_id = p_user and n.kind = p_kind and n.created_at >= latest.decided_at
        )
    )
$$;


--
-- Name: can_notify_job_review(uuid, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_notify_job_review(p_user uuid, p_kind text, p_path text, p_params jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
  select p_kind in ('job_released', 'job_removed')
    and exists (
      select 1
      from public.current_api_actor() actor
      join public.jobs j
        on j.id = (regexp_match(p_path, '^/jobs/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$'))[1]::uuid
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and j.client_id = p_user and j.client_id <> actor.actor_id
        and j.status::text = case p_kind when 'job_released' then 'open' else 'cancelled' end
        and (p_params = '{}'::jsonb or p_params = jsonb_build_object('job_title', j.title))
        -- The actor's own audit row for this outcome, written in this decision (within 5 minutes).
        and exists (
          select 1 from public.audit_log l
          where l.actor_id = actor.actor_id and l.target_type = 'job' and l.target_id = j.id
            and l.action = case p_kind when 'job_released' then 'job.release' else 'job.remove' end
            and l.created_at > statement_timestamp() - interval '5 minutes'
        )
        -- Once per decision is enforced by notifications_one_job_review.
    )
$_$;


--
-- Name: certificate_storage_path(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.certificate_storage_path(certificate_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select c.storage_path
  from public.certificates c
  where c.id = certificate_id
    and (select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor())
$$;


--
-- Name: chat_thread(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chat_thread(p_application_id uuid) RETURNS TABLE(application_id uuid, applied_at timestamp with time zone, job_id uuid, title text, other_id uuid, is_client boolean, writable boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select a.id, a.created_at, j.id, j.title,
         case when actor.actor_id = j.client_id then a.worker_id else j.client_id end,
         actor.actor_id = j.client_id, a.status in ('pending', 'hired')
  from public.applications a
  join public.jobs j on j.id = a.job_id
  cross join public.current_api_actor() actor
  where a.id = p_application_id
    and actor.is_active and actor.actor_id in (a.worker_id, j.client_id)
$$;


--
-- Name: chat_threads(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chat_threads() RETURNS TABLE(application_id uuid, applied_at timestamp with time zone, job_id uuid, title text, other_id uuid, is_client boolean, writable boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select a.id, a.created_at, j.id, j.title,
         case when actor.actor_id = j.client_id then a.worker_id else j.client_id end,
         actor.actor_id = j.client_id, a.status in ('pending', 'hired')
  from public.current_api_actor() actor
  join public.applications a on a.worker_id = actor.actor_id
  join public.jobs j on j.id = a.job_id
  where actor.is_active
  union all
  select a.id, a.created_at, j.id, j.title, a.worker_id, true, a.status in ('pending', 'hired')
  from public.current_api_actor() actor
  join public.jobs j on j.client_id = actor.actor_id
  join public.applications a on a.job_id = j.id
  where actor.is_active
$$;


--
-- Name: check_application_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_application_limit() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if public.job_is_full(new.job_id, true) then
    raise exception 'job has reached its limit of applications' using errcode = 'JK008';
  end if;
  return null;
end
$$;


--
-- Name: check_application_requirements(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_application_requirements() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if exists (
    select 1
    from public.jobs j
    join public.category_requirements r on r.category_id = j.category_id and r.is_active
    where j.id = new.job_id
      and not exists (
        select 1 from public.certificates c
        where c.worker_id = new.worker_id and c.requirement_id = r.id and c.status = 'approved'
      )
  ) then
    raise exception 'a required certificate is missing' using errcode = 'JK006';
  end if;
  return null;
end
$$;


--
-- Name: check_ledger_currency(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_ledger_currency() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: clear_finished_email_payload(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.clear_finished_email_payload() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  new.params := '{}';
  new.to_email := null;
  return new;
end
$$;


--
-- Name: clear_user_email_verification(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.clear_user_email_verification() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if new.erased_at is not null then
    new.email := null;
    new.pending_email := null;
    new.email_verified_at := null;
  -- confirm_own_email must be owned by jeeker_migrator for this exemption.
  elsif new.email is distinct from old.email and not (
    current_user = 'jeeker_migrator' and old.pending_email is not null
    and new.email = old.pending_email and new.pending_email is null
    and new.email_verified_at is not null
  ) then
    new.email_verified_at := null;
  end if;
  return new;
end
$$;


--
-- Name: close_applications_of_cancelled_job(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_applications_of_cancelled_job() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  update public.applications set status = 'closed', shortlisted = false
   where job_id = new.id and status = 'pending';
  return null;
end
$$;


--
-- Name: close_review_windows(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_review_windows() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  due_id uuid;
begin
  for due_id in
    select b.id from public.bookings b
    where b.status = 'completed' and b.review_window_ends_at <= now()
      and exists (select 1 from public.reviews r where r.booking_id = b.id and not r.visible)
    order by b.review_window_ends_at, b.id
    for update of b skip locked
  loop
    begin
      perform public.publish_reviews(due_id);
    exception when others then
      raise warning 'closing review window failed for booking %: %', due_id, sqlerrm;
    end;
  end loop;
end
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: support_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.support_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    category text NOT NULL,
    message text NOT NULL,
    booking_id uuid,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    closed_by uuid,
    request_key text NOT NULL,
    close_key text,
    CONSTRAINT support_requests_category_check CHECK ((category = ANY (ARRAY['account'::text, 'payment'::text, 'booking'::text, 'safety'::text, 'other'::text]))),
    CONSTRAINT support_requests_check CHECK ((((status = 'open'::text) AND (closed_at IS NULL) AND (closed_by IS NULL) AND (close_key IS NULL)) OR ((status = 'closed'::text) AND (closed_at IS NOT NULL) AND (closed_by IS NOT NULL) AND (closed_by <> user_id) AND (close_key IS NOT NULL)))),
    CONSTRAINT support_requests_close_key_check CHECK (((char_length(close_key) >= 1) AND (char_length(close_key) <= 255))),
    CONSTRAINT support_requests_message_check CHECK (((message ~ '[^[:space:]]'::text) AND (char_length(message) <= 2000))),
    CONSTRAINT support_requests_request_key_check CHECK (((char_length(request_key) >= 1) AND (char_length(request_key) <= 255)))
);


--
-- Name: close_support_request(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_support_request(p_id uuid, p_key text) RETURNS TABLE(item public.support_requests, replayed boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: confirm_account_phone(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.confirm_account_phone(p_id uuid, p_phone text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  update public.users u set phone = p_phone from public.current_api_actor() a
  where a.actor_id = p_id and a.is_active and u.id = p_id and u.erased_at is null
    and (u.phone is null or u.phone = p_phone);
  if found then return 'verified'; end if;
  return 'stale';
exception when unique_violation then
  return 'taken';
end
$$;


--
-- Name: confirm_own_email(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.confirm_own_email(p_email text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  update public.users u
  set email = coalesce(u.pending_email, u.email), pending_email = null,
      email_verified_at = case when u.pending_email is null then coalesce(u.email_verified_at, now()) else now() end
  from public.current_api_actor() a
  where a.actor_id = u.id and a.is_active and u.erased_at is null and coalesce(u.pending_email, u.email) = p_email;

  if found then
    return 'verified';
  end if;
  return 'stale';
exception
  when unique_violation then
    return 'taken';
end
$$;


--
-- Name: create_account_session(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_account_session(p_id uuid, p_digest text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: create_provider_session(uuid, text, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_provider_session(p_id uuid, p_digest text, p_provider text, p_subject text, p_issued_at timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  -- Read after the lock, and with the account held: it may have lost this way in since the API looked it up.
  perform 1 from public.users u join public.auth_identities i on i.user_id = u.id
  where u.id = p_id and i.provider = p_provider and i.subject = p_subject
    and i.created_at <= p_issued_at and u.admin_level is null for share of u;
  if not found or not public.create_account_session(p_id, p_digest) then return false; end if;
  update public.account_sessions set provider = p_provider where digest = p_digest;
  return true;
end
$$;


--
-- Name: current_api_actor(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_api_actor() RETURNS TABLE(actor_id uuid, is_client boolean, is_worker boolean, admin_level public.admin_level, is_active boolean, is_system boolean)
    LANGUAGE sql STABLE SECURITY DEFINER ROWS 1
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
  with context as (
    select current_setting('app.user_id', true) as user_id, current_setting('app.user_proof', true) as proof
  )
  select u.id, u.is_client, u.is_worker, u.admin_level, u.suspended_at is null, false
  from context c
  cross join public.api_actor_key k
  join public.users u on u.id = case
    when c.user_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.user_id::uuid
  end
  -- Hashes are compared, not the proofs: how long that takes tells nothing about the right proof.
  where sha256(convert_to(c.proof, 'UTF8')) = sha256(convert_to(encode(
    sha256(k.outer_pad || sha256(k.inner_pad || convert_to(
      c.user_id || '|' || pg_backend_pid() || '|' || extract(epoch from now()), 'UTF8'))), 'hex'), 'UTF8'))
$_$;


--
-- Name: current_user_email(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_user_email() RETURNS TABLE(email text, email_verified boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select u.email, u.email_verified_at is not null
  from public.current_api_actor() a
  join public.users u on u.id = a.actor_id
  where u.erased_at is null
$$;


--
-- Name: current_user_pending_email(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_user_pending_email() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select u.pending_email from public.current_api_actor() a
  join public.users u on u.id = a.actor_id where u.erased_at is null
$$;


--
-- Name: current_user_private_fields(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_user_private_fields() RETURNS TABLE(date_of_birth date, payout_recipient text, phone text, surname text)
    LANGUAGE sql STABLE SECURITY DEFINER ROWS 1
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select u.date_of_birth, u.payout_recipient, u.phone, u.surname
  from public.current_api_actor() a
  join public.users u on u.id = a.actor_id
$$;


--
-- Name: current_user_sign_in_providers(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_user_sign_in_providers() RETURNS text[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select coalesce(array_agg(i.provider order by i.provider), '{}')
  from public.current_api_actor() a join public.auth_identities i on i.user_id = a.actor_id
$$;


--
-- Name: decide_report(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.decide_report(p_report uuid, p_decision text, p_note text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  current_actor record;
  r record;
  outcome text;
  note text := nullif(btrim(p_note), '');
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('moderator', 'super_admin'), false) then
    raise exception 'Only a moderator or super admin can decide a report' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('action', 'dismiss') or char_length(note) > 500 then
    raise exception 'Bad decision or note' using errcode = '22023';
  end if;
  outcome := case p_decision when 'action' then 'actioned' else 'dismissed' end;
  select id, reporter_id, target_user_id, target_job_id, status::text as status, decided_by
    into r from public.reports where id = p_report for update;
  if not found then
    raise exception 'No such report' using errcode = 'P0002';
  end if;
  -- The actor may have been demoted or suspended while this call waited.
  select admin_level, suspended_at into current_actor from public.users where id = actor.actor_id for share;
  if coalesce(current_actor.admin_level::text, '') not in ('moderator', 'super_admin')
     or current_actor.suspended_at is not null then
    raise exception 'Only a moderator or super admin can decide a report' using errcode = '42501';
  end if;
  if r.reporter_id = actor.actor_id or r.target_user_id is not distinct from actor.actor_id or exists (
    select 1 from public.jobs j where j.id = r.target_job_id and j.client_id = actor.actor_id
  ) then
    raise exception 'You cannot decide a report that involves you' using errcode = 'JK001';
  end if;
  if r.status <> 'open' then
    if r.status = outcome and r.decided_by = actor.actor_id then
      return outcome;
    end if;
    raise exception 'This report was already decided' using errcode = 'JK003';
  end if;
  update public.reports
     set status = outcome::public.report_status, decided_by = actor.actor_id,
         decided_at = statement_timestamp(), decision_note = note
   where id = p_report;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'report.' || p_decision, 'report', p_report,
          case when note is null then '{}'::jsonb else jsonb_build_object('reason', note) end);
  return outcome;
end
$$;


--
-- Name: device_tokens_to_notify(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.device_tokens_to_notify(p_user_id uuid) RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER ROWS 5
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select d.token from public.device_tokens d
  where d.user_id = p_user_id and (d.session_digest is null or exists (
    select 1 from public.account_sessions s
    where s.digest = d.session_digest and s.user_id = d.user_id and s.expires_at > now()))
$$;


--
-- Name: email_for_account(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_account() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if new.erased_at is not null then
    -- The BEFORE UPDATE trigger already cleared NEW.email.
    if old.erased_at is null and old.email_verified_at is not null then
      perform public.enqueue_event_email(new.id, 'account_deleted', new.id::text, '{}', old.email);
    end if;
  elsif old.suspended_at is null and new.suspended_at is not null then
    perform public.enqueue_event_email(new.id, 'account_suspended', extract(epoch from new.suspended_at)::text, '{}');
  elsif old.suspended_at is not null and new.suspended_at is null then
    perform public.enqueue_event_email(new.id, 'account_restored', extract(epoch from old.suspended_at)::text, '{}');
  end if;
  return new;
exception when others then
  return new;
end
$$;


--
-- Name: email_for_booking(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_booking() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  title text;
begin
  select j.title into strict title from public.jobs j where j.id = new.job_id;
  if new.status = 'marked_done' then
    perform public.enqueue_event_email(new.client_id, 'job_marked_done', new.id::text, jsonb_build_object('jobTitle', title));
  else
    perform public.enqueue_event_email(new.worker_id, 'job_completed', new.id::text, jsonb_build_object('jobTitle', title));
  end if;
  return new;
exception when others then
  return new;
end
$$;


--
-- Name: email_for_dispute(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_dispute() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  booking record;
  email_params jsonb;
begin
  select b.client_id, b.worker_id, j.title into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id where b.id = new.booking_id;
  email_params := jsonb_build_object('jobTitle', booking.title);
  if tg_op = 'INSERT' then
    perform public.enqueue_event_email(
      case new.raised_by when booking.client_id then booking.worker_id when booking.worker_id then booking.client_id end,
      'dispute_opened', new.id::text, email_params);
  else
    email_params := email_params || jsonb_build_object('outcome', new.decision);
    perform public.enqueue_event_email(booking.client_id, 'dispute_decided', new.id::text, email_params);
    perform public.enqueue_event_email(booking.worker_id, 'dispute_decided', new.id::text, email_params);
  end if;
  return new;
exception when others then
  return new;
end
$$;


--
-- Name: email_for_notification(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_notification() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  booking record;
  email_kind text;
  email_params jsonb;
begin
  select b.id, b.client_id, b.worker_id, b.price_cents, b.fee_cents, b.currency, j.title
    into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id
    where b.id = split_part(new.path, '/', 3)::uuid;

  email_params := jsonb_build_object('jobTitle', booking.title);
  case new.kind
    when 'hire' then
      if new.user_id <> booking.worker_id then return new; end if;
      email_kind := 'hired';
    when 'payment' then
      if new.user_id <> booking.client_id then return new; end if;
      email_kind := 'payment_received';
      email_params := email_params || jsonb_build_object(
        'cents', booking.price_cents + booking.fee_cents, 'currency', booking.currency);
    when 'cancellation' then
      email_kind := 'booking_cancelled';
  end case;
  perform public.enqueue_event_email(new.user_id, email_kind, booking.id::text, email_params);
  return new;
exception when others then
  return new;
end
$$;


--
-- Name: email_for_report(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_report() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  perform public.enqueue_event_email(new.reporter_id, 'report_outcome', new.id::text,
    jsonb_build_object('outcome', case when new.status = 'actioned' then 'actioned' else 'closed' end));
  return new;
exception when others then
  return new;
end
$$;


--
-- Name: email_for_settlement(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_settlement() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  booking record;
  email_params jsonb;
begin
  select b.client_id, b.worker_id, j.title into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id where b.id = new.booking_id;
  email_params := jsonb_build_object('jobTitle', booking.title, 'cents', new.amount_cents, 'currency', new.currency);
  if tg_table_name = 'payouts' then
    perform public.enqueue_event_email(booking.worker_id, 'payout_released', new.booking_id::text, email_params);
  elsif tg_table_name = 'unmatched_charges' then
    perform public.enqueue_event_email(booking.client_id, 'refund_issued', new.id::text, email_params);
  else
    perform public.enqueue_event_email(booking.client_id, 'refund_issued', new.booking_id::text, email_params);
  end if;
  return new;
exception when others then
  return new;
end
$$;


--
-- Name: email_for_sign_in_provider(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_for_sign_in_provider() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  identity public.auth_identities := coalesce(new, old);
begin
  perform public.enqueue_event_email(identity.user_id,
    identity.provider || case tg_op when 'INSERT' then '_added' else '_removed' end,
    gen_random_uuid()::text, '{}');
  return null;
exception when others then
  return null;
end
$$;


--
-- Name: enqueue_event_email(uuid, text, text, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enqueue_event_email(recipient uuid, email_kind text, event_key text, email_params jsonb, deleted_address text DEFAULT NULL::text) RETURNS void
    LANGUAGE sql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  insert into public.email_outbox (user_id, kind, dedupe_key, params, to_email)
  select recipient, email_kind, email_kind || ':' || event_key || ':' || recipient, email_params, deleted_address
  where (email_kind = 'account_deleted' and deleted_address is not null)
     or (email_kind <> 'account_deleted' and exists (
       select 1 from public.users u where u.id = recipient
         and u.email_verified_at is not null and u.erased_at is null
     ))
  on conflict (dedupe_key) do nothing
$$;


--
-- Name: expire_unpaid_bookings(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.expire_unpaid_bookings() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  due_id uuid;
begin
  for due_id in
    select id from public.bookings
    where status = 'awaiting_payment' and expires_at <= now()
    order by expires_at
    for update skip locked
  loop
    begin
      update public.bookings set status = 'cancelled' where id = due_id;
    exception when others then
      raise warning 'unpaid expiry failed for booking %: %', due_id, SQLERRM;
    end;
  end loop;
end
$$;


--
-- Name: finish_account_erasure(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finish_account_erasure(p_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  update public.account_erasures set paths = '{}', bookings = '[]', finished_at = statement_timestamp()
  where user_id = p_id and finished_at is null
$$;


--
-- Name: freeze_disputed_booking(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.freeze_disputed_booking() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  update public.bookings set status = 'disputed'
  where id = new.booking_id and status in ('funded', 'marked_done');
  if not found then
    raise exception 'booking cannot be disputed' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_application_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_application_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  perform 1 from public.jobs where id = new.job_id and status = 'open' for no key update;
  if not found then
    raise exception 'job is not open' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_application_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_application_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: guard_audit_log(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_audit_log() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  raise exception 'The audit log is append-only' using errcode = '42501';
end
$$;


--
-- Name: guard_booking_erasure(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_booking_erasure() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(least(new.client_id, new.worker_id)::text, 160));
  perform pg_advisory_xact_lock_shared(hashtextextended(greatest(new.client_id, new.worker_id)::text, 160));
  if exists (select 1 from public.users where id in (new.client_id, new.worker_id) and erased_at is not null) then
    raise exception 'booking participant is unavailable' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_booking_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_booking_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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
  if new.fee_cents is distinct from (
    select div(new.price_cents::numeric * fee_rate_bps + 5000, 10000)
    from public.money_config
  ) then
    raise exception 'booking fee must match the configured fee rate' using errcode = '23514';
  end if;

  -- Version the job as well as locking it. A concurrent job edit with
  -- an older repeatable-read snapshot must retry rather than miss the booking.
  update public.jobs set price_cents = price_cents where id = new.job_id;
  new.expires_at := now() + make_interval(mins => public.booking_payment_window_minutes());
  return new;
end
$$;


--
-- Name: guard_booking_proof_photo_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_booking_proof_photo_insert() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  -- Lock the parent before counting. Mark-done and other inserts take the same lock.
  perform 1 from public.bookings
  where id = new.booking_id and status = 'funded' and worker_id = new.uploaded_by
    and (current_user <> 'jeeker_app' or worker_id = (select actor_id from public.current_api_actor()))
  for update;
  if not found then
    raise exception 'proof requires the worker on a funded booking' using errcode = '42501';
  end if;

  -- Keep this in sync with PROOF_PHOTO_MAX_COUNT in packages/shared/src/constants.ts.
  if (select count(*) from public.booking_proof_photos where booking_id = new.booking_id) >= 5 then
    raise exception 'booking proof photo limit reached'
      using errcode = '23514', constraint = 'booking_proof_photos_limit';
  end if;
  -- Version the parent so a concurrent repeatable-read insert must retry.
  update public.bookings set status = status where id = new.booking_id;
  return new;
end
$$;


--
-- Name: guard_booking_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_booking_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  if (new.expires_at, new.funded_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    new.auto_release_at := new.marked_done_at + make_interval(hours => public.booking_auto_release_hours());
    return new;
  end if;

  if new.auto_release_at is distinct from old.auto_release_at then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id in (old.client_id, old.worker_id)
      and old.status in ('funded', 'marked_done') and new.status = 'disputed'
      and exists (select 1 from public.disputes d where d.booking_id = old.id))
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;


--
-- Name: guard_certificate_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_certificate_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if (new.id, new.worker_id, new.requirement_id, new.storage_path, new.created_at)
    is distinct from (old.id, old.worker_id, old.requirement_id, old.storage_path, old.created_at) then
    raise exception 'Certificate submission fields are immutable' using errcode = '42501';
  end if;
  if old.status <> 'pending' or new.status = 'pending' then
    raise exception 'Only a pending certificate can be decided' using errcode = '42501';
  end if;
  if new.decided_by is null
    or new.decided_by is distinct from (select actor_id from public.current_api_actor())
    or new.decided_at is null then
    raise exception 'A certificate decision requires the current actor and a timestamp' using errcode = '42501';
  end if;
  if new.status = 'rejected' and new.rejection_reason is null then
    raise exception 'A certificate rejection requires a reason' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_id_document_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_id_document_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if (new.id, new.user_id, new.storage_path, new.created_at)
    is distinct from (old.id, old.user_id, old.storage_path, old.created_at) then
    raise exception 'ID document submission fields are immutable' using errcode = '42501';
  end if;
  if old.status <> 'pending' or new.status = 'pending' then
    raise exception 'Only a pending ID document can be decided' using errcode = '42501';
  end if;
  if new.decided_by is null
    or new.decided_by is distinct from (select actor_id from public.current_api_actor())
    or new.decided_at is null then
    raise exception 'An ID document decision requires the current actor and a timestamp' using errcode = '42501';
  end if;
  if new.status = 'rejected' and new.rejection_reason is null then
    raise exception 'An ID document rejection requires a reason' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_job_place(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_job_place() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if current_user = 'jeeker_app' and old.client_id is distinct from (select actor_id from public.current_api_actor()) then
    raise exception 'job update is not allowed for this actor' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_job_price(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_job_price() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if exists (
    select 1 from public.bookings b where b.job_id = old.id and b.status not in ('cancelled', 'refunded')
  ) then
    raise exception 'job price, currency and start time are fixed while the job has a live booking' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_job_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_job_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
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
    and (to_jsonb(new) - 'status' - 'public_location') = (to_jsonb(old) - 'status' - 'public_location')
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


--
-- Name: guard_ledger_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_ledger_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  booking_state public.booking_status;
  hold_cents bigint;
  outflow_cents numeric;
begin
  select status into booking_state
  from public.bookings where id = new.booking_id for update;

  if not found then
    return new; -- The foreign key rejects a missing booking.
  end if;

  if new.type = 'hold' then
    if booking_state <> 'awaiting_payment' then
      raise exception 'ledger holds require an awaiting-payment booking' using errcode = '23514';
    end if;
  else
    if booking_state not in ('funded', 'marked_done', 'disputed') then
      raise exception 'ledger outflows require a funded, marked-done or disputed booking' using errcode = '23514';
    end if;
    if new.provider_event_id is null then
      raise exception 'ledger outflows require a provider event id' using errcode = '23514';
    end if;

    select max(amount_cents) filter (where type = 'hold'),
           coalesce(sum(amount_cents) filter (where type in ('release', 'fee', 'refund')), 0)
    into hold_cents, outflow_cents
    from public.ledger_entries where booking_id = new.booking_id;

    if hold_cents is null then
      raise exception 'ledger outflows require a hold for the booking' using errcode = '23514';
    end if;
    if outflow_cents + new.amount_cents > hold_cents then
      raise exception 'ledger outflows cannot exceed the booking hold' using errcode = '23514';
    end if;
  end if;

  -- A waiter with an older snapshot must retry so it can see this ledger row.
  update public.bookings set funded_at = funded_at where id = new.booking_id;

  return new;
end
$$;


--
-- Name: guard_offering_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_offering_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: guard_system_job_transition(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_system_job_transition() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if current_user = 'jeeker_system' and new.status is distinct from old.status
    and not (
      (old.status = 'open' and new.status = 'filled')
      or (old.status = 'filled' and new.status in ('open', 'cancelled'))
    ) then
    raise exception 'job transition is not allowed for the system role' using errcode = '42501';
  end if;
  return new;
end
$$;


--
-- Name: guard_user_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_user_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: id_document_storage_path(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.id_document_storage_path(document_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select d.storage_path
  from public.id_documents d
  where d.id = document_id
    and (select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor())
$$;


--
-- Name: is_blocked_between(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_blocked_between() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$ select blocked from public.block_pair_status $$;


--
-- Name: job_decided_by_actor(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.job_decided_by_actor(p_job uuid, p_action text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select p_action in ('job.release', 'job.remove') and exists (
    select 1
    from public.current_api_actor() actor
    join public.audit_log l on l.actor_id = actor.actor_id
    where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
      and l.target_type = 'job' and l.target_id = p_job and l.action = p_action
  )
$$;


--
-- Name: job_is_full(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.job_is_full(p_job_id uuid, p_inserted boolean DEFAULT false) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select j.applicant_cap is not null and j.applicant_cap <= (
    select count(*) - p_inserted::integer from public.applications a
    where a.job_id = j.id and a.status <> 'withdrawn'
  )
  from public.jobs j where j.id = p_job_id
$$;


--
-- Name: job_private_location(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.job_private_location(p_job_id uuid) RETURNS TABLE(address text, location public.geography)
    LANGUAGE sql STABLE SECURITY DEFINER ROWS 1
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select j.address, j.location
  from public.jobs j cross join public.current_api_actor() a
  where j.id = p_job_id and (
    j.client_id = a.actor_id
    or (a.is_active and exists (
      select from public.bookings b
      where b.job_id = j.id and b.worker_id = a.actor_id
        and b.funded_at is not null and b.status in ('funded', 'marked_done', 'disputed')
    ))
  )
$$;


--
-- Name: my_application_jobs(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.my_application_jobs() RETURNS TABLE(id uuid, title text, starts_at timestamp with time zone, area text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select j.id, j.title, j.starts_at, j.area
  from public.current_api_actor() actor
  join public.applications a on a.worker_id = actor.actor_id
  join public.jobs j on j.id = a.job_id
  where actor.is_active
$$;


--
-- Name: notice_enabled(uuid, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notice_enabled(p_user uuid, p_kind text, p_path text, p_params jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select case
    when p_kind in ('payment', 'cancellation') then true
    when coalesce(nullif(current_setting('role', true), 'none'), session_user::text) = 'jeeker_system'
      or public.can_notify(p_user, p_kind, p_path)
      or public.can_notify_id_document(p_user, p_kind, p_path, p_params)
      or public.can_notify_certificate(p_user, p_kind, p_path, p_params)
      or public.can_notify_job_review(p_user, p_kind, p_path, p_params)
    then coalesce((select (s.notifications ->> p_kind)::boolean from public.user_settings s where s.user_id = p_user), true)
    else true
  end
$$;


--
-- Name: own_offering_bases(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.own_offering_bases() RETURNS TABLE(offering_id uuid, base_location public.geography)
    LANGUAGE sql STABLE SECURITY DEFINER ROWS 10
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select o.id, o.base_location from public.offerings o
  where o.worker_id = (select actor_id from public.current_api_actor())
$$;


--
-- Name: pending_account_erasures(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pending_account_erasures() RETURNS TABLE(account_id uuid, object_paths text[], booking_scopes jsonb)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  delete from public.account_erasures where finished_at < now() - interval '1 day';
  with batch as (
    select user_id from public.account_erasures where finished_at is null
    order by attempted_at nulls first, started_at, user_id limit 25 for update skip locked
  )
  update public.account_erasures e set attempted_at = statement_timestamp()
    from batch where e.user_id = batch.user_id
  returning e.user_id, e.paths, e.bookings
$$;


--
-- Name: publish_reviews(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.publish_reviews(booking_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
declare
  worker uuid;
  category uuid;
begin
  select b.worker_id, j.category_id into strict worker, category
  from public.bookings b join public.jobs j on j.id = b.job_id
  where b.id = $1;

  -- Serialise publications for the same offering, including across different bookings.
  perform 1 from public.offerings o where o.worker_id = worker and o.category_id = category for update;

  update public.reviews r set visible = true where r.booking_id = $1;

  update public.offerings o set rating_avg = (
    select avg(r.stars) from public.reviews r join public.bookings b on b.id = r.booking_id
    where r.visible and r.subject_id = worker and r.category_id = category and r.subject_id = b.worker_id
  )
  where o.worker_id = worker and o.category_id = category;
end
$_$;


--
-- Name: read_admin_disputes(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.read_admin_disputes(p_dispute uuid) RETURNS TABLE(id uuid, title text, created_at timestamp with time zone, detail jsonb)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can review disputes' using errcode = '42501';
  end if;
  if p_dispute is null then
    return query select d.id, j.title, d.created_at, null::jsonb
      from public.disputes d
      join public.bookings b on b.id = d.booking_id
      join public.jobs j on j.id = b.job_id
      where d.status = 'open' and actor.actor_id not in (b.client_id, b.worker_id)
      order by d.created_at, d.id;
    return;
  end if;
  if exists (
    select 1 from public.disputes d join public.bookings b on b.id = d.booking_id
    where d.id = p_dispute and actor.actor_id in (b.client_id, b.worker_id)
  ) then
    raise exception 'Staff cannot review their own disputes' using errcode = '42501';
  end if;

  return query select d.id, j.title, d.created_at, jsonb_build_object(
    'id', d.id, 'createdAt', d.created_at, 'reason', d.reason, 'evidenceKeys', d.evidence, 'raisedBy', d.raised_by,
    'booking', jsonb_build_object(
      'id', b.id, 'title', j.title, 'priceCents', b.price_cents, 'feeCents', b.fee_cents,
      'currency', b.currency, 'status', b.status, 'startsAt', j.starts_at,
      'fundedAt', b.funded_at, 'markedDoneAt', b.marked_done_at,
      'clientFirstName', c.first_name, 'workerFirstName', w.first_name
    ),
    'proofKeys', coalesce((
      select jsonb_agg(p.object_path order by p.created_at, p.id)
      from public.booking_proof_photos p where p.booking_id = b.id and p.uploaded_by = b.worker_id
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'createdAt', m.created_at,
        'sender', case when m.sender_id = b.client_id then 'client' else 'worker' end) order by m.created_at, m.id)
      from public.messages m where m.application_id = b.application_id and m.sender_id in (b.client_id, b.worker_id)
    ), '[]'::jsonb),
    'ledger', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.type, 'amountCents', l.amount_cents,
        'currency', l.currency, 'createdAt', l.created_at) order by l.created_at, l.id)
      from public.ledger_entries l where l.booking_id = b.id
    ), '[]'::jsonb),
    'resolution', case when d.status = 'resolved' then jsonb_build_object(
      'id', d.id, 'decision', d.decision, 'status', d.status, 'bookingStatus', b.status,
      'clientRefundCents', d.client_refund_cents, 'workerPayoutCents', d.worker_payout_cents,
      'platformFeeCents', case when d.decision = 'refund' then 0 else b.fee_cents end,
      'currency', b.currency
    ) end
  )
  from public.disputes d
  join public.bookings b on b.id = d.booking_id
  join public.jobs j on j.id = b.job_id
  join public.users c on c.id = b.client_id
  join public.users w on w.id = b.worker_id
  where d.id = p_dispute;
end
$$;


--
-- Name: read_failed_payments(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.read_failed_payments() RETURNS TABLE(kind text, id uuid, booking_id uuid, reference text, provider_event_id text, job_title text, amount_cents bigint, currency text, reason text, attempts integer, last_error text, failed_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER ROWS 20
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can read failed payments' using errcode = '42501';
  end if;
  return query
    select q.kind, q.id, q.booking_id, q.reference, q.provider_event_id, j.title, q.amount_cents, q.currency, q.reason,
           q.attempts, q.last_error, q.updated_at
    from (
      select 'refund' as kind, r.booking_id as id, r.booking_id, r.booking_id::text as reference,
             null as provider_event_id, r.amount_cents, r.currency, null as reason, r.attempts, r.last_error, r.updated_at
        from public.booking_refunds r where r.status = 'failed'
      union all
      select 'payout', p.booking_id, p.booking_id, p.booking_id::text,
             null, p.amount_cents, p.currency, null, p.attempts, p.last_error, p.updated_at
        from public.payouts p where p.status = 'failed'
      union all
      select 'unmatched_charge', u.id, u.booking_id, u.reference,
             u.provider_event_id, u.amount_cents, u.currency, u.reason, u.attempts, u.last_error, u.updated_at
        from public.unmatched_charges u where u.status = 'failed'
    ) q
    left join public.bookings b on b.id = q.booking_id
    left join public.jobs j on j.id = b.job_id
    where actor.actor_id is distinct from b.client_id and actor.actor_id is distinct from b.worker_id
    order by q.updated_at, q.kind, q.id;
end
$$;


--
-- Name: reject_ledger_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_ledger_mutation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  raise exception 'ledger entries are append-only' using errcode = '55000';
end
$$;


--
-- Name: release_booking(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_booking(booking_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
declare
  booking public.bookings%rowtype;
begin
  select * into booking from public.bookings where id = $1 for update;
  if booking.status = 'completed' then
    return 'already_completed';
  end if;
  if booking.status is distinct from 'marked_done' then
    return 'invalid_state';
  end if;

  insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
  values (booking.id, 'release', booking.price_cents, booking.currency, 'release:' || booking.id);
  if booking.fee_cents > 0 then
    insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
    values (booking.id, 'fee', booking.fee_cents, booking.currency, 'fee:' || booking.id);
  end if;

  update public.bookings set status = 'completed' where id = booking.id;
  insert into public.payouts (booking_id, amount_cents, currency, idempotency_key)
  values (booking.id, booking.price_cents, booking.currency, 'payout:' || booking.id);
  perform pg_notify('payouts', booking.id::text);
  return 'released';
end
$_$;


--
-- Name: release_device_token(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_device_token(p_token text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  -- Serialize claims for this token even while there is no row to lock.
  perform pg_advisory_xact_lock(hashtextextended(p_token, 0));
  delete from public.device_tokens d using public.current_api_actor() a
  where a.is_active and d.token = p_token and d.user_id <> a.actor_id;
end
$$;


--
-- Name: release_due_bookings(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_due_bookings() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  due_id uuid;
begin
  for due_id in
    select id from public.bookings
    where status = 'marked_done' and auto_release_at <= now()
    order by auto_release_at, id
    -- No batch limit: a capped batch would retry the same failing rows every run and
    -- starve newer bookings. ponytail: one sweep holds its row locks until it commits;
    -- add a cursor past failed rows if the due backlog ever reaches thousands.
    for update skip locked
  loop
    begin
      perform public.release_booking(due_id);
    exception when others then
      raise warning 'auto-release failed for booking %', due_id;
    end;
  end loop;
end
$$;


--
-- Name: remove_auth_identities(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remove_auth_identities() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  delete from public.auth_identities where user_id = new.id;
  delete from public.account_sessions where user_id = new.id and (found or provider is not null);
  return null;
end
$$;


--
-- Name: remove_sign_in_provider(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remove_sign_in_provider(p_id uuid, p_session text, p_provider text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  -- Alone with the account: a sign-in or an addition that is under way ends before this, or starts after it.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 160));
  -- The account before its identities, as when somebody becomes staff. The other way round both could wait for each other.
  perform 1 from public.users where id = p_id for share;
  delete from public.auth_identities where user_id = p_id and provider = p_provider;
  if not found then return; end if;
  delete from public.account_sessions where user_id = p_id and provider = p_provider and digest is distinct from p_session;
  -- The sessions that stay count as old, so adding it again takes a new code.
  update public.account_sessions set created_at = '-infinity' where user_id = p_id;
end
$$;


--
-- Name: renew_api_actor_key(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.renew_api_actor_key() RETURNS void
    LANGUAGE sql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  delete from public.api_actor_key;
  with fresh as materialized (
    select sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())) as key
  ), padded as (
    select key, key || decode(repeat('00', 32), 'hex') as block from fresh
  )
  insert into public.api_actor_key (key, inner_pad, outer_pad)
  select key,
    (select string_agg(set_byte('\x00', 0, get_byte(block, i) # 54), '' order by i) from generate_series(0, 63) i),
    (select string_agg(set_byte('\x00', 0, get_byte(block, i) # 92), '' order by i) from generate_series(0, 63) i)
  from padded;
$$;


--
-- Name: report_job_is_own(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.report_job_is_own(p_job_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select j.client_id = a.actor_id
  from public.jobs j cross join public.current_api_actor() a
  where j.id = p_job_id and a.is_active
$$;


--
-- Name: require_booking_settlement(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.require_booking_settlement() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  hold_cents bigint;
  release_cents bigint;
  fee_cents bigint;
  refund_cents numeric;
begin
  if new.status = old.status then
    return new;
  end if;

  if old.status in ('completed', 'refunded', 'cancelled') then
    raise exception 'terminal booking status cannot change' using errcode = '23514';
  end if;

  if new.status in ('completed', 'refunded') and old.status not in ('funded', 'marked_done', 'disputed') then
    raise exception 'booking settlement requires a funded, marked-done or disputed booking' using errcode = '23514';
  end if;

  if new.status = 'cancelled' and old.status = 'awaiting_payment' then
    if exists (select 1 from public.ledger_entries where booking_id = new.id) then
      raise exception 'cancelling an unpaid booking requires an empty ledger' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.status in ('completed', 'refunded')
    or (new.status = 'cancelled' and old.status in ('funded', 'marked_done', 'disputed')) then
    select max(amount_cents) filter (where type = 'hold'),
           max(amount_cents) filter (where type = 'release'),
           max(amount_cents) filter (where type = 'fee'),
           sum(amount_cents) filter (where type = 'refund')
    into hold_cents, release_cents, fee_cents, refund_cents
    from public.ledger_entries where booking_id = new.id;

    if new.status = 'refunded' and refund_cents is null then
      raise exception 'refunding a booking requires a ledger refund' using errcode = '23514';
    end if;
    if hold_cents is null
      or coalesce(release_cents, 0)::numeric + coalesce(fee_cents, 0) + coalesce(refund_cents, 0) <> hold_cents then
      raise exception 'booking settlement requires ledger outflows equal to the hold' using errcode = '23514';
    end if;
    if new.status = 'completed' and refund_cents is null
      and (release_cents is distinct from new.price_cents or coalesce(fee_cents, 0) <> new.fee_cents) then
      raise exception 'completing without a refund requires the booking price and fee split' using errcode = '23514';
    end if;
  end if;

  return new;
end
$$;


--
-- Name: require_verified_booking_hold(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.require_verified_booking_hold() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: resolve_dispute(uuid, public.dispute_decision, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_dispute(p_dispute uuid, p_decision public.dispute_decision, p_worker_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  booking public.bookings%rowtype;
  dispute public.disputes%rowtype;
  worker_cents bigint;
  refund_cents bigint;
  fee_cents bigint;
  resolution jsonb;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can resolve disputes' using errcode = '42501';
  end if;
  -- Hold the actor's eligibility until commit. The booking lock follows the order used by
  -- dispute creation and payment settlement. Each booking has exactly one dispute.
  perform 1 from public.users
    where id = actor.actor_id and suspended_at is null and admin_level in ('finance', 'super_admin')
    for share;
  if not found then
    raise exception 'Only active finance staff can resolve disputes' using errcode = '42501';
  end if;
  select b.* into booking
    from public.disputes d join public.bookings b on b.id = d.booking_id
    where d.id = p_dispute for update of b;
  if not found then
    raise exception 'No such dispute' using errcode = 'P0002';
  end if;
  if actor.actor_id in (booking.client_id, booking.worker_id) then
    raise exception 'Staff cannot resolve their own disputes' using errcode = '42501';
  end if;
  select * into strict dispute from public.disputes where id = p_dispute for update;
  -- Re-check the actor now that the locks are held.
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can resolve disputes' using errcode = '42501';
  end if;
  if actor.actor_id in (booking.client_id, booking.worker_id) then
    raise exception 'Staff cannot resolve their own disputes' using errcode = '42501';
  end if;

  if dispute.status = 'resolved' and (
    p_decision is distinct from dispute.decision or actor.actor_id is distinct from dispute.decided_by
    or p_worker_cents is distinct from case when dispute.decision = 'split' then dispute.worker_payout_cents end
  ) then
    raise exception 'Dispute already resolved' using errcode = 'JK004';
  end if;
  if p_decision is null or (case when p_decision = 'split' then
    p_worker_cents is null or p_worker_cents < 1 or p_worker_cents >= booking.price_cents
    else p_worker_cents is not null end)
  then
    raise exception 'Invalid worker amount' using errcode = 'JK003';
  end if;

  worker_cents := case p_decision when 'release' then booking.price_cents
    when 'split' then p_worker_cents else 0 end;
  fee_cents := case when p_decision = 'refund' then 0 else booking.fee_cents end;
  refund_cents := booking.price_cents + booking.fee_cents - worker_cents - fee_cents;
  resolution := jsonb_build_object(
    'id', p_dispute, 'decision', p_decision, 'status', 'resolved',
    'bookingStatus', case when p_decision = 'release' then 'completed' else 'refunded' end,
    'clientRefundCents', refund_cents, 'workerPayoutCents', worker_cents, 'platformFeeCents', fee_cents,
    'currency', booking.currency
  );
  if dispute.status = 'resolved' then
    return jsonb_build_object('bookingId', booking.id, 'resolution', resolution, 'replayed', true);
  end if;
  if booking.status <> 'disputed' then
    raise exception 'Booking is not disputed' using errcode = 'JK005';
  end if;

  -- Use the existing ledger settlement guard and queue keys. Only positive outflows are recorded.
  insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
  select booking.id, flow.kind, flow.cents, booking.currency, flow.kind::text || ':' || booking.id
  from (values ('refund'::public.ledger_type, refund_cents), ('release', worker_cents), ('fee', fee_cents))
    as flow(kind, cents)
  where flow.cents > 0;

  update public.bookings set status = (resolution->>'bookingStatus')::public.booking_status where id = booking.id;
  if refund_cents > 0 then
    insert into public.booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
    values (booking.id, refund_cents, booking.currency, 'refund:' || booking.id, actor.actor_id);
  end if;
  if worker_cents > 0 then
    insert into public.payouts (booking_id, amount_cents, currency, idempotency_key)
    values (booking.id, worker_cents, booking.currency, 'payout:' || booking.id);
    perform pg_notify('payouts', booking.id::text);
  end if;

  update public.disputes set status = 'resolved', decision = p_decision,
    client_refund_cents = refund_cents, worker_payout_cents = worker_cents,
    decided_by = actor.actor_id, decided_at = now() where id = dispute.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'dispute.resolve', 'dispute', dispute.id,
    resolution - 'id' - 'status' - 'bookingStatus');
  return jsonb_build_object('bookingId', booking.id, 'resolution', resolution, 'replayed', false);
end
$$;


--
-- Name: retry_failed_payment(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.retry_failed_payment(p_kind text, p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  payment record;
begin
  -- The level cannot be taken away between this check and the commit.
  perform 1 from public.users where id = (select actor_id from public.current_api_actor()) for share;
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can send a payment again' using errcode = '42501';
  end if;
  case p_kind
    when 'refund' then
      select r.booking_id, r.amount_cents, r.currency, r.status into payment
        from public.booking_refunds r where r.booking_id = p_id for update;
    when 'payout' then
      select p.booking_id, p.amount_cents, p.currency, p.status into payment
        from public.payouts p where p.booking_id = p_id for update;
    when 'unmatched_charge' then
      select u.booking_id, u.amount_cents, u.currency, u.status into payment
        from public.unmatched_charges u where u.id = p_id for update;
  end case;
  if not found then
    raise exception 'No such payment' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.bookings b
             where b.id = payment.booking_id and actor.actor_id in (b.client_id, b.worker_id)) then
    raise exception 'Staff cannot send a payment of their own booking again' using errcode = '42501';
  end if;
  if payment.status <> 'failed' then
    raise exception 'This payment has not failed' using errcode = 'JK005';
  end if;

  case p_kind
    when 'refund' then
      update public.booking_refunds
        set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
        where booking_id = p_id;
    when 'payout' then
      update public.payouts
        set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
        where booking_id = p_id;
    when 'unmatched_charge' then
      update public.unmatched_charges
        set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
        where id = p_id;
  end case;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, p_kind || '.retry', p_kind, p_id, jsonb_build_object(
    'from', 'failed', 'to', 'pending', 'amountCents', payment.amount_cents, 'currency', payment.currency));
end
$$;


--
-- Name: save_category(uuid, text, boolean, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_category(p_id uuid, p_name text, p_needs_review boolean, p_is_active boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  v_name text := btrim(p_name);
  old record;
  new_id uuid;
  was jsonb := '{}';
  now_ jsonb := '{}';
begin
  select * into actor from public.current_api_actor();
  if actor.actor_id is null or not coalesce(actor.is_active, false)
     or coalesce(actor.admin_level::text, '') <> 'super_admin' then
    raise exception 'Only a super admin can manage categories' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) not between 2 and 60 then
    raise exception 'A category name has 2 to 60 characters' using errcode = '22023';
  end if;
  begin
    if p_id is null then
      perform 1 from public.users where id = actor.actor_id for share;
      if not found or exists (
        select 1 from public.users where id = actor.actor_id
          and (coalesce(admin_level::text, '') <> 'super_admin' or suspended_at is not null)
      ) then
        raise exception 'Only a super admin can manage categories' using errcode = '42501';
      end if;
      insert into public.categories (name, needs_review, is_active)
      values (v_name, coalesce(p_needs_review, false), coalesce(p_is_active, true))
      returning id into new_id;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (actor.actor_id, 'category.create', 'category', new_id,
              jsonb_build_object('to', (select jsonb_build_object('name', c.name,
                'needs_review', c.needs_review, 'is_active', c.is_active)
                from public.categories c where c.id = new_id)));
      return new_id;
    end if;
    -- Lock the row, then lock and re-read the actor: it may have been demoted or suspended while this call waited.
    select * into old from public.categories where id = p_id for update;
    if not found then
      raise exception 'No such category' using errcode = 'P0002';
    end if;
    perform 1 from public.users where id = actor.actor_id for share;
    if not found or exists (
      select 1 from public.users where id = actor.actor_id
        and (coalesce(admin_level::text, '') <> 'super_admin' or suspended_at is not null)
    ) then
      raise exception 'Only a super admin can manage categories' using errcode = '42501';
    end if;
    p_needs_review := coalesce(p_needs_review, old.needs_review);
    p_is_active := coalesce(p_is_active, old.is_active);
    if v_name is distinct from old.name then
      was := was || jsonb_build_object('name', old.name);
      now_ := now_ || jsonb_build_object('name', v_name);
    end if;
    if p_needs_review is distinct from old.needs_review then
      was := was || jsonb_build_object('needs_review', old.needs_review);
      now_ := now_ || jsonb_build_object('needs_review', p_needs_review);
    end if;
    if p_is_active is distinct from old.is_active then
      was := was || jsonb_build_object('is_active', old.is_active);
      now_ := now_ || jsonb_build_object('is_active', p_is_active);
    end if;
    if now_ = '{}' then
      return p_id;
    end if;
    update public.categories set name = v_name, needs_review = p_needs_review, is_active = p_is_active
    where id = p_id;
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (actor.actor_id, 'category.update', 'category', p_id, jsonb_build_object('from', was, 'to', now_));
    return p_id;
  exception when unique_violation then
    raise exception 'That category name is taken' using errcode = 'JK003';
  end;
end
$$;


--
-- Name: save_category_requirement(uuid, uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_category_requirement(p_id uuid, p_category uuid, p_name text, p_is_active boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  v_name text := btrim(p_name);
  old record;
  new_id uuid;
  was jsonb := '{}';
  now_ jsonb := '{}';
begin
  select * into actor from public.current_api_actor();
  if actor.actor_id is null or not coalesce(actor.is_active, false)
     or coalesce(actor.admin_level::text, '') <> 'super_admin' then
    raise exception 'Only a super admin can manage categories' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) not between 2 and 80 then
    raise exception 'A requirement name has 2 to 80 characters' using errcode = '22023';
  end if;
  if p_id is null then
    perform 1 from public.categories where id = p_category for update;
    if not found then
      raise exception 'No such category' using errcode = 'P0002';
    end if;
  else
    select * into old from public.category_requirements where id = p_id and category_id = p_category for update;
    if not found then
      raise exception 'No such requirement' using errcode = 'P0002';
    end if;
  end if;
  -- Lock and re-read the actor: it may have been demoted or suspended while this call waited for the lock.
  perform 1 from public.users where id = actor.actor_id for share;
  if not found or exists (
    select 1 from public.users where id = actor.actor_id
      and (coalesce(admin_level::text, '') <> 'super_admin' or suspended_at is not null)
  ) then
    raise exception 'Only a super admin can manage categories' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.category_requirements (category_id, name, is_active)
    values (p_category, v_name, coalesce(p_is_active, true))
    returning id into new_id;
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (actor.actor_id, 'category_requirement.create', 'category_requirement', new_id,
            jsonb_build_object('to', jsonb_build_object('category_id', p_category, 'name', v_name,
              'is_active', coalesce(p_is_active, true))));
    return new_id;
  end if;
  p_is_active := coalesce(p_is_active, old.is_active);
  if v_name is distinct from old.name then
    was := was || jsonb_build_object('name', old.name);
    now_ := now_ || jsonb_build_object('name', v_name);
  end if;
  if p_is_active is distinct from old.is_active then
    was := was || jsonb_build_object('is_active', old.is_active);
    now_ := now_ || jsonb_build_object('is_active', p_is_active);
  end if;
  if now_ = '{}' then
    return p_id;
  end if;
  update public.category_requirements set name = v_name, is_active = p_is_active
  where id = p_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'category_requirement.update', 'category_requirement', p_id,
          jsonb_build_object('from', was, 'to', now_));
  return p_id;
end
$$;


--
-- Name: set_admin_level(uuid, public.admin_level); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_admin_level(target uuid, level public.admin_level) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  person record;
  current_actor record;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level = 'super_admin', false) then
    raise exception 'Only a super admin can change admin levels' using errcode = '42501';
  end if;
  if actor.actor_id = target then
    raise exception 'You cannot change your own admin level' using errcode = 'JK001';
  end if;
  -- Lock both rows in id order, so two super admins demoting each other cannot both succeed, then
  -- re-read the actor: it may have been demoted or suspended while this call waited.
  perform 1 from public.users where id in (actor.actor_id, target) order by id for update;
  select admin_level, suspended_at into current_actor from public.users where id = actor.actor_id;
  if current_actor.admin_level is distinct from 'super_admin' or current_actor.suspended_at is not null then
    raise exception 'Only a super admin can change admin levels' using errcode = '42501';
  end if;
  select id, is_client, is_worker, admin_level into person from public.users where id = target;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;
  if person.is_client or person.is_worker then
    raise exception 'Not a staff account' using errcode = 'JK002';
  end if;
  if person.admin_level is not distinct from level then
    return;
  end if;
  -- Never leave no active super admin. The own-row rule already prevents it; this stays as a cheap guard.
  if person.admin_level = 'super_admin' and not exists (
    select 1 from public.users where admin_level = 'super_admin' and suspended_at is null and id <> target
  ) then
    raise exception 'The last super admin cannot be changed' using errcode = '42501';
  end if;
  update public.users set admin_level = level where id = target;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'admin_level.set', 'user', target,
          jsonb_build_object('from', person.admin_level, 'to', level));
end
$$;


--
-- Name: set_booking_review_window(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_booking_review_window() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
begin
  if new.status = 'completed' and old.status <> 'completed' then
    new.review_window_ends_at := now() + make_interval(days => (
      select review_window_days from public.money_config
    ));
  end if;
  return new;
end
$$;


--
-- Name: set_user_suspended(uuid, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_user_suspended(p_target uuid, p_suspend boolean, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
declare
  actor record;
  person record;
  current_actor record;
  note text := nullif(btrim(p_reason), '');
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('moderator', 'super_admin'), false) then
    raise exception 'Only a moderator or super admin can suspend accounts' using errcode = '42501';
  end if;
  if actor.actor_id = p_target then
    raise exception 'You cannot suspend or restore your own account' using errcode = 'JK001';
  end if;
  if p_suspend is null or char_length(note) > 500 then
    raise exception 'Invalid suspension request' using errcode = '22023';
  end if;
  -- Lock both rows in id order, then re-read the actor: it may have been demoted or suspended
  -- while this call waited.
  perform 1 from public.users where id in (actor.actor_id, p_target) order by id for update;
  select admin_level, suspended_at into current_actor from public.users where id = actor.actor_id;
  if not coalesce(current_actor.admin_level in ('moderator', 'super_admin'), false)
     or current_actor.suspended_at is not null then
    raise exception 'Only a moderator or super admin can suspend accounts' using errcode = '42501';
  end if;
  select id, admin_level, suspended_at into person from public.users where id = p_target;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;
  if person.admin_level is not null and current_actor.admin_level <> 'super_admin' then
    raise exception 'Only a super admin can suspend or restore a staff account' using errcode = 'JK003';
  end if;
  if (person.suspended_at is not null) = p_suspend then
    return;
  end if;
  update public.users
     set suspended_at = case when p_suspend then statement_timestamp() end
   where id = p_target;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, case when p_suspend then 'user.suspend' else 'user.restore' end, 'user', p_target,
          case when note is null then '{}'::jsonb else jsonb_build_object('reason', note) end);
end
$$;


--
-- Name: sign_in_by_email(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sign_in_by_email(p_email text) RETURNS uuid
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  insert into public.users (email, email_verified_at) values (p_email, now())
    on conflict (email) where email_verified_at is not null
    do update set email = excluded.email returning id
$$;


--
-- Name: sign_in_by_phone(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sign_in_by_phone(p_phone text) RETURNS uuid
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  insert into public.users (phone) values (p_phone)
    on conflict (phone) do update set phone = excluded.phone returning id
$$;


--
-- Name: sign_in_by_provider(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sign_in_by_provider(p_provider text, p_subject text) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
  select i.user_id from public.auth_identities i
  join public.users u on u.id = i.user_id
  where i.provider = p_provider and i.subject = p_subject and u.erased_at is null and u.admin_level is null
$$;


--
-- Name: reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    author_id uuid NOT NULL,
    subject_id uuid NOT NULL,
    category_id uuid NOT NULL,
    stars smallint NOT NULL,
    comment text,
    visible boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reviews_comment_check CHECK (((comment IS NULL) OR (length(comment) <= 500))),
    CONSTRAINT reviews_stars_check CHECK (((stars >= 1) AND (stars <= 5)))
);


--
-- Name: submit_review(uuid, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.submit_review(booking_id uuid, stars integer, comment text) RETURNS public.reviews
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $_$
declare
  booking public.bookings;
  actor record;
  result public.reviews;
begin
  select a.*, u.id_verified into actor from public.current_api_actor() a
  join public.users u on u.id = a.actor_id;
  if actor.actor_id is null or not actor.is_active or not actor.id_verified
     or not (actor.is_client or actor.is_worker) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if $2 is null or $2 not between 1 and 5 then
    raise exception 'invalid_stars' using errcode = '23514';
  end if;

  select * into booking from public.bookings b where b.id = $1 for update;
  if not found or actor.actor_id not in (booking.client_id, booking.worker_id) then
    raise exception 'not_found' using errcode = 'P1901';
  end if;
  if booking.status <> 'completed' or booking.review_window_ends_at is null
     or clock_timestamp() >= booking.review_window_ends_at then
    raise exception 'not_reviewable' using errcode = 'P1902';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = $1 and r.author_id = actor.actor_id) then
    raise exception 'already_reviewed' using errcode = 'P1903';
  end if;

  insert into public.reviews (booking_id, author_id, subject_id, category_id, stars, comment)
  select booking.id, actor.actor_id,
         case when actor.actor_id = booking.client_id then booking.worker_id else booking.client_id end,
         j.category_id, $2, $3
  from public.jobs j where j.id = booking.job_id
  returning * into result;

  if (select count(*) from public.reviews r where r.booking_id = $1) = 2 then
    perform public.publish_reviews($1);
    result.visible := true;
  end if;
  return result;
end
$_$;


--
-- Name: user_email_verified(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_email_verified(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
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


--
-- Name: user_has_phone(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_has_phone(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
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


--
-- Name: account_erasures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_erasures (
    user_id uuid NOT NULL,
    session_digest text NOT NULL,
    request_digest text NOT NULL,
    paths text[] DEFAULT '{}'::text[] NOT NULL,
    bookings jsonb DEFAULT '[]'::jsonb NOT NULL,
    started_at timestamp with time zone DEFAULT statement_timestamp() NOT NULL,
    attempted_at timestamp with time zone,
    finished_at timestamp with time zone
);


--
-- Name: account_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_sessions (
    digest text NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    provider text,
    CONSTRAINT account_sessions_digest_check CHECK ((digest ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT account_sessions_provider_check CHECK ((provider = ANY (ARRAY['google'::text, 'apple'::text])))
);


--
-- Name: api_actor_key; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_actor_key (
    only_row boolean DEFAULT true NOT NULL,
    key bytea NOT NULL,
    inner_pad bytea NOT NULL,
    outer_pad bytea NOT NULL,
    CONSTRAINT api_actor_key_inner_pad_check CHECK ((length(inner_pad) = 64)),
    CONSTRAINT api_actor_key_key_check CHECK ((length(key) = 32)),
    CONSTRAINT api_actor_key_only_row_check CHECK (only_row),
    CONSTRAINT api_actor_key_outer_pad_check CHECK ((length(outer_pad) = 64))
);


--
-- Name: applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.applications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    job_id uuid NOT NULL,
    worker_id uuid NOT NULL,
    offering_id uuid NOT NULL,
    note text,
    shortlisted boolean DEFAULT false NOT NULL,
    status public.application_status DEFAULT 'pending'::public.application_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid NOT NULL,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT statement_timestamp() NOT NULL,
    CONSTRAINT audit_log_check CHECK (((action ~ '^[a-z_]+\.[a-z_]+$'::text) AND (target_type ~ '^[a-z_]+$'::text))),
    CONSTRAINT audit_log_details_check CHECK (((jsonb_typeof(details) = 'object'::text) AND (pg_column_size(details) < 2048)))
);


--
-- Name: auth_identities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_identities (
    provider text NOT NULL,
    subject text NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT auth_identities_provider_check CHECK ((provider = ANY (ARRAY['google'::text, 'apple'::text]))),
    CONSTRAINT auth_identities_subject_check CHECK (((length(subject) >= 1) AND (length(subject) <= 255)))
);


--
-- Name: blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocks (
    blocker_id uuid NOT NULL,
    blocked_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT blocks_check CHECK ((blocker_id <> blocked_id))
);


--
-- Name: block_pair_status; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.block_pair_status WITH (security_barrier='true') AS
 SELECT (EXISTS ( SELECT 1
           FROM (public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
             JOIN public.blocks b ON ((((b.blocker_id = a.actor_id) AND (b.blocked_id = peer.id)) OR ((b.blocker_id = peer.id) AND (b.blocked_id = a.actor_id)))))
          WHERE a.is_active)) AS blocked
   FROM ( SELECT (NULLIF(current_setting('app.block_peer_id'::text, true), ''::text))::uuid AS id) peer;


--
-- Name: booking_proof_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_proof_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    uploaded_by uuid NOT NULL,
    object_path text NOT NULL,
    content_type text NOT NULL,
    size_bytes integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_proof_photos_content_type_check CHECK ((content_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text]))),
    CONSTRAINT booking_proof_photos_size_bytes_check CHECK (((size_bytes > 0) AND (size_bytes <= 4194304)))
);


--
-- Name: booking_refunds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_refunds (
    booking_id uuid NOT NULL,
    amount_cents bigint NOT NULL,
    currency text NOT NULL,
    idempotency_key text NOT NULL,
    requested_by uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_operation_id text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_refunds_amount_cents_check CHECK ((amount_cents > 0)),
    CONSTRAINT booking_refunds_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT booking_refunds_check CHECK ((idempotency_key = ('refund:'::text || booking_id))),
    CONSTRAINT booking_refunds_check1 CHECK (((status = 'sent'::text) = (provider_operation_id IS NOT NULL))),
    CONSTRAINT booking_refunds_check2 CHECK (
CASE status
    WHEN 'sent'::text THEN (last_error IS NULL)
    WHEN 'failed'::text THEN (last_error IS NOT NULL)
    ELSE true
END),
    CONSTRAINT booking_refunds_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT booking_refunds_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bookings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    job_id uuid NOT NULL,
    application_id uuid NOT NULL,
    client_id uuid NOT NULL,
    worker_id uuid NOT NULL,
    price_cents bigint NOT NULL,
    fee_cents bigint NOT NULL,
    currency character(3) NOT NULL,
    status public.booking_status DEFAULT 'awaiting_payment'::public.booking_status NOT NULL,
    expires_at timestamp with time zone,
    funded_at timestamp with time zone,
    original_starts_at timestamp with time zone NOT NULL,
    marked_done_at timestamp with time zone,
    auto_release_at timestamp with time zone,
    review_window_ends_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bookings_fee_cents_check CHECK ((fee_cents >= 0)),
    CONSTRAINT bookings_price_cents_check CHECK ((price_cents > 0))
);


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    needs_review boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: category_requirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.category_requirements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    category_id uuid NOT NULL,
    name text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT statement_timestamp() NOT NULL
);


--
-- Name: certificates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.certificates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    worker_id uuid NOT NULL,
    requirement_id uuid NOT NULL,
    storage_path text NOT NULL,
    status public.certificate_status DEFAULT 'pending'::public.certificate_status NOT NULL,
    rejection_reason text,
    created_at timestamp with time zone DEFAULT statement_timestamp() NOT NULL,
    decided_at timestamp with time zone,
    decided_by uuid,
    CONSTRAINT certificates_check CHECK ((((decided_by IS NOT NULL) = (status <> 'pending'::public.certificate_status)) AND ((decided_at IS NOT NULL) = (status <> 'pending'::public.certificate_status)))),
    CONSTRAINT certificates_check1 CHECK ((storage_path ~~ (('certificates/'::text || (worker_id)::text) || '/_%'::text)))
);


--
-- Name: device_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.device_tokens (
    user_id uuid NOT NULL,
    token text NOT NULL,
    platform text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    session_digest text,
    CONSTRAINT device_tokens_platform_check CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text]))),
    CONSTRAINT device_tokens_token_check CHECK (((length(token) >= 1) AND (length(token) <= 200)))
);


--
-- Name: disputes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.disputes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    raised_by uuid NOT NULL,
    reason text NOT NULL,
    evidence jsonb DEFAULT '[]'::jsonb NOT NULL,
    status public.dispute_status DEFAULT 'open'::public.dispute_status NOT NULL,
    decision public.dispute_decision,
    client_refund_cents bigint,
    worker_payout_cents bigint,
    decided_by uuid,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT disputes_evidence_check CHECK (
CASE
    WHEN (jsonb_typeof(evidence) = 'array'::text) THEN ((jsonb_array_length(evidence) <= 5) AND (NOT jsonb_path_exists(evidence, '$[*]?(@.type() != "string" || !(@ like_regex "^.{0,150}.{0,150}$" flag "s"))'::jsonpath)))
    ELSE false
END),
    CONSTRAINT disputes_reason_check CHECK (((length(btrim(reason)) >= 10) AND (length(btrim(reason)) <= 1000)))
);


--
-- Name: email_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_outbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    to_email text,
    dedupe_key text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    failed_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_outbox_attempts_check CHECK (((attempts >= 0) AND (attempts <= 5))),
    CONSTRAINT email_outbox_check CHECK (((to_email IS NULL) OR (kind = 'account_deleted'::text))),
    CONSTRAINT email_outbox_check1 CHECK ((num_nonnulls(sent_at, failed_at) <= 1)),
    CONSTRAINT email_outbox_check2 CHECK (((to_email IS NULL) OR ((sent_at IS NULL) AND (failed_at IS NULL)))),
    CONSTRAINT email_outbox_check3 CHECK (((params = '{}'::jsonb) OR ((sent_at IS NULL) AND (failed_at IS NULL)))),
    CONSTRAINT email_outbox_kind_check CHECK ((kind = ANY (ARRAY['hired'::text, 'payment_received'::text, 'booking_cancelled'::text, 'job_marked_done'::text, 'job_completed'::text, 'payout_released'::text, 'refund_issued'::text, 'dispute_opened'::text, 'dispute_decided'::text, 'report_outcome'::text, 'account_suspended'::text, 'account_restored'::text, 'account_deleted'::text, 'google_added'::text, 'google_removed'::text]))),
    CONSTRAINT email_outbox_last_error_check CHECK ((last_error = ANY (ARRAY['no_address'::text, 'delivery_failed'::text]))),
    CONSTRAINT email_outbox_params_check CHECK (((jsonb_typeof(params) = 'object'::text) AND (pg_column_size(params) < 1024) AND ((params - ARRAY['jobTitle'::text, 'cents'::text, 'currency'::text, 'outcome'::text]) = '{}'::jsonb)))
);


--
-- Name: id_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.id_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    storage_path text NOT NULL,
    status public.id_document_status DEFAULT 'pending'::public.id_document_status NOT NULL,
    rejection_reason text,
    created_at timestamp with time zone DEFAULT statement_timestamp() NOT NULL,
    decided_at timestamp with time zone,
    decided_by uuid,
    CONSTRAINT id_documents_check CHECK ((((decided_by IS NOT NULL) = (status <> 'pending'::public.id_document_status)) AND ((decided_at IS NOT NULL) = (status <> 'pending'::public.id_document_status)))),
    CONSTRAINT id_documents_check1 CHECK ((storage_path ~~ (('id-documents/'::text || (user_id)::text) || '/%'::text)))
);


--
-- Name: jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_id uuid NOT NULL,
    category_id uuid NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    location public.geography(Point,4326) NOT NULL,
    address text NOT NULL,
    country character(2) DEFAULT 'ZA'::bpchar NOT NULL,
    price_cents bigint NOT NULL,
    currency character(3) DEFAULT 'ZAR'::bpchar NOT NULL,
    workers_needed integer DEFAULT 1 NOT NULL,
    applicant_cap integer,
    accepting_applications boolean DEFAULT true NOT NULL,
    status public.job_status DEFAULT 'open'::public.job_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    area text,
    public_location public.geography(Point,4326) GENERATED ALWAYS AS ((public.st_snaptogrid((location)::public.geometry, (0.01)::double precision))::public.geography) STORED NOT NULL,
    CONSTRAINT jobs_applicant_cap_check CHECK ((applicant_cap > 0)),
    CONSTRAINT jobs_applicant_cap_covers_workers CHECK ((applicant_cap >= workers_needed)),
    CONSTRAINT jobs_area_check CHECK (((char_length(area) >= 1) AND (char_length(area) <= 80))),
    CONSTRAINT jobs_price_cents_check CHECK ((price_cents > 0)),
    CONSTRAINT jobs_workers_needed_check CHECK ((workers_needed > 0))
);
ALTER TABLE ONLY public.jobs ALTER COLUMN location SET STATISTICS 0;


--
-- Name: COLUMN jobs.area; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.jobs.area IS 'Client-entered suburb or neighbourhood visible to workers before hire. The exact address remains private.';


--
-- Name: ledger_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ledger_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    type public.ledger_type NOT NULL,
    amount_cents bigint NOT NULL,
    currency character(3) NOT NULL,
    provider_event_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ledger_entries_amount_cents_check CHECK ((amount_cents > 0))
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    application_id uuid NOT NULL,
    sender_id uuid NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT messages_body_check CHECK (((length(body) >= 1) AND (length(body) <= 2000)))
);


--
-- Name: money_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.money_config (
    id boolean DEFAULT true NOT NULL,
    fee_rate_bps integer NOT NULL,
    auto_release_hours integer DEFAULT 48 NOT NULL,
    payment_window_minutes integer DEFAULT 30 NOT NULL,
    review_window_days integer DEFAULT 14 NOT NULL,
    CONSTRAINT money_config_auto_release_hours_check CHECK ((auto_release_hours > 0)),
    CONSTRAINT money_config_fee_rate_bps_check CHECK (((fee_rate_bps >= 0) AND (fee_rate_bps <= 10000))),
    CONSTRAINT money_config_id_check CHECK (id),
    CONSTRAINT money_config_payment_window_minutes_check CHECK ((payment_window_minutes > 0)),
    CONSTRAINT money_config_review_window_days_check CHECK ((review_window_days > 0))
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    path text NOT NULL,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_check CHECK ((((kind = 'application'::text) AND (path ~~ '/jobs/%'::text)) OR ((kind = ANY (ARRAY['hire'::text, 'payment'::text, 'cancellation'::text])) AND (path ~~ '/bookings/%'::text)) OR ((kind = 'message'::text) AND (path ~~ '/chats/%'::text)) OR ((kind = ANY (ARRAY['id_document_approved'::text, 'id_document_rejected'::text])) AND (path = '/verify-id'::text)) OR ((kind = ANY (ARRAY['certificate_approved'::text, 'certificate_rejected'::text])) AND (path = '/certificates'::text)) OR ((kind = ANY (ARRAY['job_released'::text, 'job_removed'::text])) AND (path ~ '^/jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'::text)))),
    CONSTRAINT notifications_kind_check CHECK ((kind = ANY (ARRAY['application'::text, 'hire'::text, 'payment'::text, 'message'::text, 'cancellation'::text, 'id_document_approved'::text, 'id_document_rejected'::text, 'certificate_approved'::text, 'certificate_rejected'::text, 'job_released'::text, 'job_removed'::text]))),
    CONSTRAINT notifications_params_check CHECK (((jsonb_typeof(params) = 'object'::text) AND (pg_column_size(params) < 1024))),
    CONSTRAINT notifications_path_check CHECK ((path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(/applicants)?|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|verify-id|certificates)$'::text))
);


--
-- Name: offering_media; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.offering_media (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    offering_id uuid NOT NULL,
    file_path text NOT NULL,
    thumb_path text,
    kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT offering_media_kind_check CHECK ((kind = ANY (ARRAY['photo'::text, 'clip'::text])))
);


--
-- Name: offerings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.offerings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    worker_id uuid NOT NULL,
    category_id uuid NOT NULL,
    rate_cents bigint,
    currency character(3) DEFAULT 'ZAR'::bpchar NOT NULL,
    base_location public.geography(Point,4326) NOT NULL,
    max_distance_km integer DEFAULT 25 NOT NULL,
    availability jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    jobs_completed integer DEFAULT 0 NOT NULL,
    rating_avg numeric(3,2),
    cancellations integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    public_base_location public.geography(Point,4326) GENERATED ALWAYS AS ((public.st_snaptogrid((base_location)::public.geometry, (0.01)::double precision))::public.geography) STORED NOT NULL,
    CONSTRAINT offerings_rate_cents_check CHECK ((rate_cents >= 0))
);
ALTER TABLE ONLY public.offerings ALTER COLUMN base_location SET STATISTICS 0;


--
-- Name: payout_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payout_accounts (
    user_id uuid NOT NULL,
    provider_token text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payout_accounts_provider_token_check CHECK (((length(provider_token) >= 1) AND (length(provider_token) <= 200)))
);


--
-- Name: payouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payouts (
    booking_id uuid NOT NULL,
    amount_cents bigint NOT NULL,
    currency text NOT NULL,
    idempotency_key text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_operation_id text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payouts_amount_cents_check CHECK ((amount_cents > 0)),
    CONSTRAINT payouts_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT payouts_check CHECK ((idempotency_key = ('payout:'::text || booking_id))),
    CONSTRAINT payouts_check1 CHECK (((status = 'sent'::text) = (provider_operation_id IS NOT NULL))),
    CONSTRAINT payouts_check2 CHECK (
CASE status
    WHEN 'sent'::text THEN (last_error IS NULL)
    WHEN 'failed'::text THEN (last_error IS NOT NULL)
    ELSE true
END),
    CONSTRAINT payouts_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT payouts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phone text,
    first_name text,
    surname text,
    photo_path text,
    date_of_birth date,
    country character(2) DEFAULT 'ZA'::bpchar NOT NULL,
    is_client boolean DEFAULT false NOT NULL,
    is_worker boolean DEFAULT false NOT NULL,
    id_verified boolean DEFAULT false NOT NULL,
    payout_recipient text,
    admin_level public.admin_level,
    suspended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    erased_at timestamp with time zone,
    email text,
    email_verified_at timestamp with time zone,
    pending_email text,
    CONSTRAINT users_check CHECK (((admin_level IS NULL) OR (NOT (is_client OR is_worker)))),
    CONSTRAINT users_details_all_or_none CHECK ((((first_name IS NULL) AND (surname IS NULL) AND (date_of_birth IS NULL)) OR ((first_name IS NOT NULL) AND (surname IS NOT NULL) AND (date_of_birth IS NOT NULL)))),
    CONSTRAINT users_email_shape CHECK (((email IS NULL) OR ((length(email) <= 254) AND (email = lower(btrim(email))) AND (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'::text)))),
    CONSTRAINT users_email_verification_has_address CHECK (((email_verified_at IS NULL) OR (email IS NOT NULL))),
    CONSTRAINT users_pending_email_shape CHECK (((pending_email IS NULL) OR ((length(pending_email) <= 254) AND (pending_email = lower(btrim(pending_email))) AND (pending_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'::text)))),
    CONSTRAINT users_sign_in_identity CHECK (((phone IS NOT NULL) OR (email_verified_at IS NOT NULL)))
);


--
-- Name: published_reviews; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.published_reviews WITH (security_barrier='true') AS
 SELECT r.id,
    r.subject_id,
    r.category_id,
    r.stars,
    r.comment,
    r.created_at,
        CASE
            WHEN (r.subject_id = b.worker_id) THEN 'worker'::text
            ELSE 'client'::text
        END AS subject_role,
    u.first_name AS author_first_name
   FROM ((public.reviews r
     JOIN public.bookings b ON ((b.id = r.booking_id)))
     JOIN public.users u ON ((u.id = r.author_id)))
  WHERE (r.visible AND (EXISTS ( SELECT 1
           FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
          WHERE (a.actor_id IS NOT NULL))));


--
-- Name: reconciliation_differences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reconciliation_differences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    kind text NOT NULL,
    reference text NOT NULL,
    ledger_cents bigint,
    provider_cents bigint,
    currency character(3) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reconciliation_differences_check CHECK (((ledger_cents IS NULL) = (kind = 'missing_in_ledger'::text))),
    CONSTRAINT reconciliation_differences_check1 CHECK (((provider_cents IS NULL) = (kind = 'missing_at_provider'::text))),
    CONSTRAINT reconciliation_differences_check2 CHECK (((kind <> 'amount_mismatch'::text) OR (ledger_cents <> provider_cents))),
    CONSTRAINT reconciliation_differences_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT reconciliation_differences_kind_check CHECK ((kind = ANY (ARRAY['missing_in_ledger'::text, 'missing_at_provider'::text, 'amount_mismatch'::text]))),
    CONSTRAINT reconciliation_differences_ledger_cents_check CHECK (((ledger_cents >= 1) AND (ledger_cents <= '9007199254740991'::bigint))),
    CONSTRAINT reconciliation_differences_provider_cents_check CHECK (((provider_cents >= 1) AND (provider_cents <= '9007199254740991'::bigint))),
    CONSTRAINT reconciliation_differences_reference_check CHECK ((reference <> ''::text))
);


--
-- Name: reconciliation_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reconciliation_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    period_from timestamp with time zone NOT NULL,
    period_to timestamp with time zone NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    status text NOT NULL,
    checked_count integer NOT NULL,
    difference_count integer NOT NULL,
    CONSTRAINT reconciliation_runs_check CHECK (((difference_count >= 0) AND (difference_count <= checked_count))),
    CONSTRAINT reconciliation_runs_check1 CHECK (((period_from < period_to) AND (finished_at >= started_at))),
    CONSTRAINT reconciliation_runs_check2 CHECK (((status = 'differences'::text) = (difference_count > 0))),
    CONSTRAINT reconciliation_runs_check3 CHECK (((status <> 'failed'::text) OR (checked_count = 0))),
    CONSTRAINT reconciliation_runs_checked_count_check CHECK ((checked_count >= 0)),
    CONSTRAINT reconciliation_runs_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'differences'::text, 'failed'::text])))
);


--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reporter_id uuid NOT NULL,
    target_user_id uuid,
    target_job_id uuid,
    reason public.report_reason NOT NULL,
    details text,
    status public.report_status DEFAULT 'open'::public.report_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    decision_note text,
    CONSTRAINT reports_check CHECK ((num_nonnulls(target_user_id, target_job_id) = 1)),
    CONSTRAINT reports_check1 CHECK ((target_user_id <> reporter_id)),
    CONSTRAINT reports_check2 CHECK (((decided_by IS NULL) = (decided_at IS NULL))),
    CONSTRAINT reports_decision_note_check CHECK ((char_length(decision_note) <= 500)),
    CONSTRAINT reports_details_check CHECK ((char_length(details) <= 500))
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


--
-- Name: sign_in_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sign_in_attempts (
    key text NOT NULL,
    next_send_at timestamp with time zone NOT NULL,
    wrong_count integer NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT sign_in_attempts_key_check CHECK ((key ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT sign_in_attempts_wrong_count_check CHECK ((wrong_count >= 0))
);


--
-- Name: unmatched_charges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.unmatched_charges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_event_id text NOT NULL,
    reference text NOT NULL,
    booking_id uuid,
    amount_cents bigint NOT NULL,
    currency text NOT NULL,
    reason text NOT NULL,
    idempotency_key text GENERATED ALWAYS AS (('refund-unmatched:'::text || provider_event_id)) STORED NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_operation_id text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT unmatched_charges_amount_cents_check CHECK ((amount_cents > 0)),
    CONSTRAINT unmatched_charges_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT unmatched_charges_check CHECK (((reason = 'unknown_booking'::text) = (booking_id IS NULL))),
    CONSTRAINT unmatched_charges_check1 CHECK (((booking_id IS NULL) OR ((booking_id)::text = lower(reference)))),
    CONSTRAINT unmatched_charges_check2 CHECK (((status = 'sent'::text) = (provider_operation_id IS NOT NULL))),
    CONSTRAINT unmatched_charges_check3 CHECK (
CASE status
    WHEN 'sent'::text THEN (last_error IS NULL)
    WHEN 'failed'::text THEN (last_error IS NOT NULL)
    ELSE true
END),
    CONSTRAINT unmatched_charges_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT unmatched_charges_provider_event_id_check CHECK (((char_length(provider_event_id) >= 1) AND (char_length(provider_event_id) <= 255))),
    CONSTRAINT unmatched_charges_reason_check CHECK ((reason = ANY (ARRAY['unknown_booking'::text, 'not_payable'::text, 'amount_mismatch'::text, 'duplicate_charge'::text]))),
    CONSTRAINT unmatched_charges_reference_check CHECK (((char_length(reference) >= 1) AND (char_length(reference) <= 255))),
    CONSTRAINT unmatched_charges_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: user_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_settings (
    user_id uuid NOT NULL,
    language text DEFAULT 'en'::text NOT NULL,
    notifications jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT user_settings_language_supported CHECK ((language = 'en'::text)),
    CONSTRAINT user_settings_notifications_known_booleans CHECK (
CASE
    WHEN (jsonb_typeof(notifications) = 'object'::text) THEN (((notifications - ARRAY['application'::text, 'hire'::text, 'payment'::text, 'message'::text, 'cancellation'::text, 'id_document_approved'::text, 'id_document_rejected'::text, 'certificate_approved'::text, 'certificate_rejected'::text, 'job_released'::text, 'job_removed'::text]) = '{}'::jsonb) AND (NOT jsonb_path_exists(notifications, '$.*?(@.type() != "boolean")'::jsonpath)))
    ELSE false
END)
);


--
-- Name: account_erasures account_erasures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_erasures
    ADD CONSTRAINT account_erasures_pkey PRIMARY KEY (user_id);


--
-- Name: account_erasures account_erasures_session_digest_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_erasures
    ADD CONSTRAINT account_erasures_session_digest_key UNIQUE (session_digest);


--
-- Name: account_sessions account_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_sessions
    ADD CONSTRAINT account_sessions_pkey PRIMARY KEY (digest);


--
-- Name: api_actor_key api_actor_key_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_actor_key
    ADD CONSTRAINT api_actor_key_pkey PRIMARY KEY (only_row);


--
-- Name: applications applications_job_id_worker_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.applications
    ADD CONSTRAINT applications_job_id_worker_id_key UNIQUE (job_id, worker_id);


--
-- Name: applications applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.applications
    ADD CONSTRAINT applications_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: auth_identities auth_identities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_identities
    ADD CONSTRAINT auth_identities_pkey PRIMARY KEY (provider, subject);


--
-- Name: auth_identities auth_identities_user_id_provider_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_identities
    ADD CONSTRAINT auth_identities_user_id_provider_key UNIQUE (user_id, provider);


--
-- Name: blocks blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_pkey PRIMARY KEY (blocker_id, blocked_id);


--
-- Name: booking_proof_photos booking_proof_photos_object_path_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_proof_photos
    ADD CONSTRAINT booking_proof_photos_object_path_key UNIQUE (object_path);


--
-- Name: booking_proof_photos booking_proof_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_proof_photos
    ADD CONSTRAINT booking_proof_photos_pkey PRIMARY KEY (id);


--
-- Name: booking_refunds booking_refunds_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_refunds
    ADD CONSTRAINT booking_refunds_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: booking_refunds booking_refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_refunds
    ADD CONSTRAINT booking_refunds_pkey PRIMARY KEY (booking_id);


--
-- Name: bookings bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pkey PRIMARY KEY (id);


--
-- Name: categories categories_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_name_key UNIQUE (name);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);


--
-- Name: category_requirements category_requirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.category_requirements
    ADD CONSTRAINT category_requirements_pkey PRIMARY KEY (id);


--
-- Name: certificates certificates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_pkey PRIMARY KEY (id);


--
-- Name: device_tokens device_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_pkey PRIMARY KEY (user_id, token);


--
-- Name: disputes disputes_booking_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disputes
    ADD CONSTRAINT disputes_booking_id_key UNIQUE (booking_id);


--
-- Name: disputes disputes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disputes
    ADD CONSTRAINT disputes_pkey PRIMARY KEY (id);


--
-- Name: email_outbox email_outbox_dedupe_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_dedupe_key_key UNIQUE (dedupe_key);


--
-- Name: email_outbox email_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_pkey PRIMARY KEY (id);


--
-- Name: id_documents id_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.id_documents
    ADD CONSTRAINT id_documents_pkey PRIMARY KEY (id);


--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);


--
-- Name: ledger_entries ledger_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_entries
    ADD CONSTRAINT ledger_entries_pkey PRIMARY KEY (id);


--
-- Name: ledger_entries ledger_entries_provider_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_entries
    ADD CONSTRAINT ledger_entries_provider_event_id_key UNIQUE (provider_event_id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: money_config money_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.money_config
    ADD CONSTRAINT money_config_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: offering_media offering_media_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offering_media
    ADD CONSTRAINT offering_media_pkey PRIMARY KEY (id);


--
-- Name: offerings offerings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offerings
    ADD CONSTRAINT offerings_pkey PRIMARY KEY (id);


--
-- Name: offerings offerings_worker_id_category_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offerings
    ADD CONSTRAINT offerings_worker_id_category_id_key UNIQUE (worker_id, category_id);


--
-- Name: payout_accounts payout_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_accounts
    ADD CONSTRAINT payout_accounts_pkey PRIMARY KEY (user_id);


--
-- Name: payouts payouts_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: payouts payouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_pkey PRIMARY KEY (booking_id);


--
-- Name: reconciliation_differences reconciliation_differences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_differences
    ADD CONSTRAINT reconciliation_differences_pkey PRIMARY KEY (id);


--
-- Name: reconciliation_runs reconciliation_runs_period_from_period_to_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_runs
    ADD CONSTRAINT reconciliation_runs_period_from_period_to_key UNIQUE (period_from, period_to);


--
-- Name: reconciliation_runs reconciliation_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_runs
    ADD CONSTRAINT reconciliation_runs_pkey PRIMARY KEY (id);


--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);


--
-- Name: reviews reviews_booking_id_author_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_booking_id_author_id_key UNIQUE (booking_id, author_id);


--
-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: sign_in_attempts sign_in_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sign_in_attempts
    ADD CONSTRAINT sign_in_attempts_pkey PRIMARY KEY (key);


--
-- Name: support_requests support_requests_close_key_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_close_key_unique UNIQUE (closed_by, close_key);


--
-- Name: support_requests support_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_pkey PRIMARY KEY (id);


--
-- Name: support_requests support_requests_user_id_request_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_user_id_request_key_key UNIQUE (user_id, request_key);


--
-- Name: unmatched_charges unmatched_charges_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unmatched_charges
    ADD CONSTRAINT unmatched_charges_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: unmatched_charges unmatched_charges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unmatched_charges
    ADD CONSTRAINT unmatched_charges_pkey PRIMARY KEY (id);


--
-- Name: unmatched_charges unmatched_charges_provider_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unmatched_charges
    ADD CONSTRAINT unmatched_charges_provider_event_id_key UNIQUE (provider_event_id);


--
-- Name: user_settings user_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_settings
    ADD CONSTRAINT user_settings_pkey PRIMARY KEY (user_id);


--
-- Name: users users_phone_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_phone_key UNIQUE (phone);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: account_sessions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX account_sessions_user ON public.account_sessions USING btree (user_id);


--
-- Name: applications_job; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX applications_job ON public.applications USING btree (job_id, status);


--
-- Name: applications_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX applications_worker ON public.applications USING btree (worker_id);


--
-- Name: audit_log_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_target ON public.audit_log USING btree (target_type, target_id, created_at DESC);


--
-- Name: blocks_blocked_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_blocked_id_idx ON public.blocks USING btree (blocked_id);


--
-- Name: booking_proof_photos_booking_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_proof_photos_booking_id ON public.booking_proof_photos USING btree (booking_id);


--
-- Name: booking_refunds_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_refunds_pending ON public.booking_refunds USING btree (next_attempt_at, created_at, booking_id) WHERE (status = 'pending'::text);


--
-- Name: bookings_auto_release; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_auto_release ON public.bookings USING btree (auto_release_at) WHERE (status = 'marked_done'::public.booking_status);


--
-- Name: bookings_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_client ON public.bookings USING btree (client_id, status);


--
-- Name: bookings_one_live_per_application; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bookings_one_live_per_application ON public.bookings USING btree (application_id) WHERE (status <> ALL (ARRAY['cancelled'::public.booking_status, 'refunded'::public.booking_status]));


--
-- Name: bookings_one_live_per_job; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bookings_one_live_per_job ON public.bookings USING btree (job_id) WHERE (status <> ALL (ARRAY['cancelled'::public.booking_status, 'refunded'::public.booking_status]));


--
-- Name: bookings_unpaid_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_unpaid_expiry ON public.bookings USING btree (expires_at) WHERE (status = 'awaiting_payment'::public.booking_status);


--
-- Name: bookings_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_worker ON public.bookings USING btree (worker_id, status);


--
-- Name: categories_name_lower; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX categories_name_lower ON public.categories USING btree (lower(name));


--
-- Name: category_requirements_by_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX category_requirements_by_category ON public.category_requirements USING btree (category_id);


--
-- Name: certificates_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX certificates_latest ON public.certificates USING btree (worker_id, requirement_id, created_at DESC, id DESC);


--
-- Name: certificates_one_current; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX certificates_one_current ON public.certificates USING btree (worker_id, requirement_id) WHERE (status = ANY (ARRAY['pending'::public.certificate_status, 'approved'::public.certificate_status]));


--
-- Name: device_tokens_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX device_tokens_token_key ON public.device_tokens USING btree (token);


--
-- Name: email_outbox_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_outbox_due ON public.email_outbox USING btree (next_attempt_at, id) WHERE ((sent_at IS NULL) AND (failed_at IS NULL));


--
-- Name: email_outbox_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_outbox_user ON public.email_outbox USING btree (user_id);


--
-- Name: id_documents_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX id_documents_latest ON public.id_documents USING btree (user_id, created_at DESC, id DESC);


--
-- Name: id_documents_one_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX id_documents_one_pending ON public.id_documents USING btree (user_id) WHERE (status = 'pending'::public.id_document_status);


--
-- Name: jobs_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX jobs_client ON public.jobs USING btree (client_id);


--
-- Name: jobs_open_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX jobs_open_category ON public.jobs USING btree (category_id, starts_at) WHERE (status = 'open'::public.job_status);


--
-- Name: jobs_open_location; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX jobs_open_location ON public.jobs USING gist (public_location) WHERE (status = 'open'::public.job_status);


--
-- Name: ledger_entries_booking_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ledger_entries_booking_id_idx ON public.ledger_entries USING btree (booking_id);


--
-- Name: ledger_entries_booking_type_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ledger_entries_booking_type_unique ON public.ledger_entries USING btree (booking_id, type) WHERE (type = ANY (ARRAY['hold'::public.ledger_type, 'release'::public.ledger_type, 'fee'::public.ledger_type]));


--
-- Name: messages_thread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX messages_thread ON public.messages USING btree (application_id, created_at, id);


--
-- Name: notifications_one_certificate_decision; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notifications_one_certificate_decision ON public.notifications USING btree (user_id, kind, ((params ->> 'certificateId'::text))) WHERE (kind = ANY (ARRAY['certificate_approved'::text, 'certificate_rejected'::text]));


--
-- Name: notifications_one_job_review; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notifications_one_job_review ON public.notifications USING btree (user_id, kind, path) WHERE (kind = ANY (ARRAY['job_released'::text, 'job_removed'::text]));


--
-- Name: notifications_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_unread ON public.notifications USING btree (user_id) WHERE (read_at IS NULL);


--
-- Name: notifications_unread_message; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notifications_unread_message ON public.notifications USING btree (user_id, path) WHERE ((kind = 'message'::text) AND (read_at IS NULL));


--
-- Name: notifications_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_created ON public.notifications USING btree (user_id, created_at DESC, id DESC);


--
-- Name: offering_media_offering_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX offering_media_offering_id ON public.offering_media USING btree (offering_id);


--
-- Name: offerings_location; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX offerings_location ON public.offerings USING gist (public_base_location) WHERE is_active;


--
-- Name: payouts_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payouts_pending ON public.payouts USING btree (next_attempt_at, created_at, booking_id) WHERE (status = 'pending'::text);


--
-- Name: reconciliation_differences_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconciliation_differences_run_idx ON public.reconciliation_differences USING btree (run_id);


--
-- Name: reconciliation_runs_latest_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconciliation_runs_latest_idx ON public.reconciliation_runs USING btree (period_to DESC, finished_at DESC, id DESC);


--
-- Name: reports_one_open_per_target; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reports_one_open_per_target ON public.reports USING btree (reporter_id, target_user_id, target_job_id) NULLS NOT DISTINCT WHERE (status = 'open'::public.report_status);


--
-- Name: reports_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_open_idx ON public.reports USING btree (created_at, id) WHERE (status = 'open'::public.report_status);


--
-- Name: reports_reporter_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_reporter_idx ON public.reports USING btree (reporter_id);


--
-- Name: reports_target_job_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_target_job_idx ON public.reports USING btree (target_job_id) WHERE (target_job_id IS NOT NULL);


--
-- Name: reports_target_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_target_user_idx ON public.reports USING btree (target_user_id) WHERE (target_user_id IS NOT NULL);


--
-- Name: reviews_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_author ON public.reviews USING btree (author_id);


--
-- Name: reviews_hidden; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_hidden ON public.reviews USING btree (booking_id) WHERE (NOT visible);


--
-- Name: reviews_subject; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_subject ON public.reviews USING btree (subject_id, category_id, created_at DESC) WHERE visible;


--
-- Name: sign_in_attempts_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sign_in_attempts_expires_at ON public.sign_in_attempts USING btree (expires_at);


--
-- Name: support_requests_open_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX support_requests_open_created_idx ON public.support_requests USING btree (created_at, id) WHERE (status = 'open'::text);


--
-- Name: support_requests_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX support_requests_user_created_idx ON public.support_requests USING btree (user_id, created_at DESC);


--
-- Name: unmatched_charges_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX unmatched_charges_pending ON public.unmatched_charges USING btree (next_attempt_at, created_at, id) WHERE (status = 'pending'::text);


--
-- Name: users_verified_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_verified_email_unique ON public.users USING btree (email) WHERE (email_verified_at IS NOT NULL);


--
-- Name: applications applications_check_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER applications_check_limit AFTER INSERT ON public.applications FOR EACH ROW WHEN ((CURRENT_USER = 'jeeker_app'::name)) EXECUTE FUNCTION public.check_application_limit();


--
-- Name: applications applications_check_requirements; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER applications_check_requirements AFTER INSERT ON public.applications FOR EACH ROW WHEN ((CURRENT_USER = 'jeeker_app'::name)) EXECUTE FUNCTION public.check_application_requirements();


--
-- Name: applications applications_guard_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER applications_guard_insert BEFORE INSERT ON public.applications FOR EACH ROW WHEN ((CURRENT_USER = 'jeeker_app'::name)) EXECUTE FUNCTION public.guard_application_insert();


--
-- Name: applications applications_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER applications_guard_update BEFORE UPDATE ON public.applications FOR EACH ROW EXECUTE FUNCTION public.guard_application_update();


--
-- Name: audit_log audit_log_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_log_append_only BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.guard_audit_log();


--
-- Name: audit_log audit_log_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON public.audit_log FOR EACH STATEMENT EXECUTE FUNCTION public.guard_audit_log();


--
-- Name: booking_proof_photos booking_proof_photos_guard_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER booking_proof_photos_guard_insert BEFORE INSERT ON public.booking_proof_photos FOR EACH ROW EXECUTE FUNCTION public.guard_booking_proof_photo_insert();


--
-- Name: bookings bookings_guard_erasure; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bookings_guard_erasure BEFORE INSERT ON public.bookings FOR EACH ROW WHEN ((CURRENT_USER = 'jeeker_app'::name)) EXECUTE FUNCTION public.guard_booking_erasure();


--
-- Name: bookings bookings_guard_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bookings_guard_insert BEFORE INSERT ON public.bookings FOR EACH ROW WHEN ((CURRENT_USER = 'jeeker_app'::name)) EXECUTE FUNCTION public.guard_booking_insert();


--
-- Name: bookings bookings_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bookings_guard_update BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.guard_booking_update();


--
-- Name: bookings bookings_require_settlement; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bookings_require_settlement BEFORE UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.require_booking_settlement();


--
-- Name: bookings bookings_require_verified_hold; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bookings_require_verified_hold BEFORE INSERT OR UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.require_verified_booking_hold();


--
-- Name: bookings bookings_set_review_window; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bookings_set_review_window BEFORE UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.set_booking_review_window();


--
-- Name: certificates certificates_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER certificates_guard_update BEFORE UPDATE ON public.certificates FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_update();


--
-- Name: disputes disputes_freeze_booking; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER disputes_freeze_booking AFTER INSERT ON public.disputes FOR EACH ROW EXECUTE FUNCTION public.freeze_disputed_booking();


--
-- Name: users email_outbox_account; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_account AFTER UPDATE ON public.users FOR EACH ROW WHEN (((new.suspended_at IS DISTINCT FROM old.suspended_at) OR (new.erased_at IS DISTINCT FROM old.erased_at))) EXECUTE FUNCTION public.email_for_account();


--
-- Name: bookings email_outbox_booking; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_booking AFTER UPDATE OF status ON public.bookings FOR EACH ROW WHEN (((new.status IS DISTINCT FROM old.status) AND (new.status = ANY (ARRAY['marked_done'::public.booking_status, 'completed'::public.booking_status])))) EXECUTE FUNCTION public.email_for_booking();


--
-- Name: email_outbox email_outbox_clear_payload; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_clear_payload BEFORE UPDATE OF sent_at, failed_at ON public.email_outbox FOR EACH ROW WHEN (((new.sent_at IS NOT NULL) OR (new.failed_at IS NOT NULL))) EXECUTE FUNCTION public.clear_finished_email_payload();


--
-- Name: disputes email_outbox_dispute_decided; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_dispute_decided AFTER UPDATE OF decision ON public.disputes FOR EACH ROW WHEN (((old.decision IS NULL) AND (new.decision IS NOT NULL))) EXECUTE FUNCTION public.email_for_dispute();


--
-- Name: disputes email_outbox_dispute_opened; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_dispute_opened AFTER INSERT ON public.disputes FOR EACH ROW EXECUTE FUNCTION public.email_for_dispute();


--
-- Name: notifications email_outbox_notification; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_notification AFTER INSERT ON public.notifications FOR EACH ROW WHEN ((new.kind = ANY (ARRAY['hire'::text, 'payment'::text, 'cancellation'::text]))) EXECUTE FUNCTION public.email_for_notification();


--
-- Name: payouts email_outbox_payout; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_payout AFTER UPDATE OF status ON public.payouts FOR EACH ROW WHEN (((new.status = 'sent'::text) AND (old.status <> 'sent'::text))) EXECUTE FUNCTION public.email_for_settlement();


--
-- Name: booking_refunds email_outbox_refund; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_refund AFTER UPDATE OF status ON public.booking_refunds FOR EACH ROW WHEN (((new.status = 'sent'::text) AND (old.status <> 'sent'::text))) EXECUTE FUNCTION public.email_for_settlement();


--
-- Name: reports email_outbox_report; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_report AFTER UPDATE OF status ON public.reports FOR EACH ROW WHEN (((old.status = 'open'::public.report_status) AND (new.status = ANY (ARRAY['closed'::public.report_status, 'actioned'::public.report_status, 'dismissed'::public.report_status])))) EXECUTE FUNCTION public.email_for_report();


--
-- Name: auth_identities email_outbox_sign_in_provider; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_sign_in_provider AFTER INSERT OR DELETE ON public.auth_identities FOR EACH ROW EXECUTE FUNCTION public.email_for_sign_in_provider();


--
-- Name: unmatched_charges email_outbox_unmatched_charge; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER email_outbox_unmatched_charge AFTER UPDATE OF status ON public.unmatched_charges FOR EACH ROW WHEN (((new.status = 'sent'::text) AND (old.status <> 'sent'::text) AND (new.booking_id IS NOT NULL))) EXECUTE FUNCTION public.email_for_settlement();


--
-- Name: id_documents id_documents_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER id_documents_guard_update BEFORE UPDATE ON public.id_documents FOR EACH ROW EXECUTE FUNCTION public.guard_id_document_update();


--
-- Name: jobs jobs_close_applications; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER jobs_close_applications AFTER UPDATE OF status ON public.jobs FOR EACH ROW WHEN (((new.status = 'cancelled'::public.job_status) AND (old.status <> 'cancelled'::public.job_status))) EXECUTE FUNCTION public.close_applications_of_cancelled_job();


--
-- Name: jobs jobs_guard_place; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER jobs_guard_place BEFORE UPDATE OF address, location ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.guard_job_place();


--
-- Name: jobs jobs_guard_price; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER jobs_guard_price BEFORE UPDATE ON public.jobs FOR EACH ROW WHEN ((((new.price_cents IS DISTINCT FROM old.price_cents) OR (new.currency IS DISTINCT FROM old.currency)) OR (new.starts_at IS DISTINCT FROM old.starts_at))) EXECUTE FUNCTION public.guard_job_price();


--
-- Name: jobs jobs_guard_system_transition; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER jobs_guard_system_transition BEFORE UPDATE OF status ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.guard_system_job_transition();


--
-- Name: jobs jobs_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER jobs_guard_update BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.guard_job_update();


--
-- Name: ledger_entries ledger_entries_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ledger_entries_append_only BEFORE DELETE OR UPDATE OR TRUNCATE ON public.ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION public.reject_ledger_mutation();


--
-- Name: ledger_entries ledger_entries_check_currency; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ledger_entries_check_currency BEFORE INSERT ON public.ledger_entries FOR EACH ROW EXECUTE FUNCTION public.check_ledger_currency();


--
-- Name: ledger_entries ledger_entries_guard_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ledger_entries_guard_insert BEFORE INSERT ON public.ledger_entries FOR EACH ROW EXECUTE FUNCTION public.guard_ledger_insert();


--
-- Name: offerings offerings_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER offerings_guard_update BEFORE UPDATE ON public.offerings FOR EACH ROW EXECUTE FUNCTION public.guard_offering_update();


--
-- Name: users remove_auth_identities; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER remove_auth_identities AFTER UPDATE OF erased_at, admin_level ON public.users FOR EACH ROW WHEN ((((old.erased_at IS NULL) AND (new.erased_at IS NOT NULL)) OR ((old.admin_level IS NULL) AND (new.admin_level IS NOT NULL)))) EXECUTE FUNCTION public.remove_auth_identities();


--
-- Name: unmatched_charges unmatched_charges_keep; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER unmatched_charges_keep BEFORE DELETE OR UPDATE OF id, provider_event_id, reference, booking_id, amount_cents, currency, reason, created_at OR TRUNCATE ON public.unmatched_charges FOR EACH STATEMENT EXECUTE FUNCTION public.reject_ledger_mutation();


--
-- Name: users users_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER users_guard_update BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_user_update();


--
-- Name: users users_reset_email_verification; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER users_reset_email_verification BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.clear_user_email_verification();


--
-- Name: account_erasures account_erasures_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_erasures
    ADD CONSTRAINT account_erasures_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: account_sessions account_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_sessions
    ADD CONSTRAINT account_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: applications applications_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.applications
    ADD CONSTRAINT applications_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.jobs(id) ON DELETE CASCADE;


--
-- Name: applications applications_offering_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.applications
    ADD CONSTRAINT applications_offering_id_fkey FOREIGN KEY (offering_id) REFERENCES public.offerings(id);


--
-- Name: applications applications_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.applications
    ADD CONSTRAINT applications_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.users(id);


--
-- Name: audit_log audit_log_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: auth_identities auth_identities_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_identities
    ADD CONSTRAINT auth_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: blocks blocks_blocked_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: blocks blocks_blocker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: booking_proof_photos booking_proof_photos_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_proof_photos
    ADD CONSTRAINT booking_proof_photos_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;


--
-- Name: booking_proof_photos booking_proof_photos_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_proof_photos
    ADD CONSTRAINT booking_proof_photos_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id);


--
-- Name: booking_refunds booking_refunds_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_refunds
    ADD CONSTRAINT booking_refunds_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;


--
-- Name: booking_refunds booking_refunds_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_refunds
    ADD CONSTRAINT booking_refunds_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: bookings bookings_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.applications(id);


--
-- Name: bookings bookings_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.users(id);


--
-- Name: bookings bookings_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.jobs(id);


--
-- Name: bookings bookings_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.users(id);


--
-- Name: category_requirements category_requirements_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.category_requirements
    ADD CONSTRAINT category_requirements_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: certificates certificates_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id);


--
-- Name: certificates certificates_requirement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES public.category_requirements(id);


--
-- Name: certificates certificates_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.users(id);


--
-- Name: device_tokens device_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: disputes disputes_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disputes
    ADD CONSTRAINT disputes_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id);


--
-- Name: disputes disputes_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disputes
    ADD CONSTRAINT disputes_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id);


--
-- Name: disputes disputes_raised_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disputes
    ADD CONSTRAINT disputes_raised_by_fkey FOREIGN KEY (raised_by) REFERENCES public.users(id);


--
-- Name: email_outbox email_outbox_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: id_documents id_documents_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.id_documents
    ADD CONSTRAINT id_documents_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id);


--
-- Name: id_documents id_documents_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.id_documents
    ADD CONSTRAINT id_documents_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: jobs jobs_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: jobs jobs_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.users(id);


--
-- Name: ledger_entries ledger_entries_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_entries
    ADD CONSTRAINT ledger_entries_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id);


--
-- Name: messages messages_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.applications(id) ON DELETE CASCADE;


--
-- Name: messages messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id);


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: offering_media offering_media_offering_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offering_media
    ADD CONSTRAINT offering_media_offering_id_fkey FOREIGN KEY (offering_id) REFERENCES public.offerings(id) ON DELETE CASCADE;


--
-- Name: offerings offerings_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offerings
    ADD CONSTRAINT offerings_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: offerings offerings_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offerings
    ADD CONSTRAINT offerings_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payout_accounts payout_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_accounts
    ADD CONSTRAINT payout_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payouts payouts_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;


--
-- Name: reconciliation_differences reconciliation_differences_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_differences
    ADD CONSTRAINT reconciliation_differences_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.reconciliation_runs(id) ON DELETE CASCADE;


--
-- Name: reports reports_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id);


--
-- Name: reports reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.users(id);


--
-- Name: reports reports_target_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_target_job_id_fkey FOREIGN KEY (target_job_id) REFERENCES public.jobs(id);


--
-- Name: reports reports_target_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_target_user_id_fkey FOREIGN KEY (target_user_id) REFERENCES public.users(id);


--
-- Name: reviews reviews_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: reviews reviews_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id);


--
-- Name: reviews reviews_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: reviews reviews_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.users(id);


--
-- Name: support_requests support_requests_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id);


--
-- Name: support_requests support_requests_closed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES public.users(id);


--
-- Name: support_requests support_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: unmatched_charges unmatched_charges_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unmatched_charges
    ADD CONSTRAINT unmatched_charges_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;


--
-- Name: user_settings user_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_settings
    ADD CONSTRAINT user_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: account_erasures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_erasures ENABLE ROW LEVEL SECURITY;

--
-- Name: account_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: api_actor_key; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_actor_key ENABLE ROW LEVEL SECURITY;

--
-- Name: api_actor_key api_actor_key_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY api_actor_key_system_select ON public.api_actor_key FOR SELECT TO jeeker_system USING (true);


--
-- Name: applications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;

--
-- Name: applications applications_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY applications_api_insert ON public.applications FOR INSERT TO jeeker_app WITH CHECK (((status = 'pending'::public.application_status) AND (NOT shortlisted) AND (EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = applications.worker_id)))) AND (EXISTS ( SELECT 1
   FROM (public.jobs j
     JOIN public.offerings o ON (((o.id = applications.offering_id) AND (o.worker_id = applications.worker_id) AND (o.category_id = j.category_id))))
  WHERE ((j.id = applications.job_id) AND (j.status = 'open'::public.job_status) AND j.accepting_applications AND (j.client_id <> applications.worker_id))))));


--
-- Name: applications applications_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY applications_api_select ON public.applications FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.actor_id = applications.worker_id) OR (a.is_active AND a.is_client AND (EXISTS ( SELECT 1
           FROM public.jobs j
          WHERE ((j.id = applications.job_id) AND (j.client_id = a.actor_id)))))))));


--
-- Name: applications applications_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY applications_api_update ON public.applications FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = applications.worker_id) OR (a.is_client AND (EXISTS ( SELECT 1
           FROM public.jobs j
          WHERE ((j.id = applications.job_id) AND (j.client_id = a.actor_id)))))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = applications.worker_id) OR (a.is_client AND (EXISTS ( SELECT 1
           FROM public.jobs j
          WHERE ((j.id = applications.job_id) AND (j.client_id = a.actor_id))))))))));


--
-- Name: applications applications_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY applications_system_select ON public.applications FOR SELECT TO jeeker_system USING (true);


--
-- Name: applications applications_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY applications_system_update ON public.applications FOR UPDATE TO jeeker_system USING (true) WITH CHECK (true);


--
-- Name: audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_log audit_log_staff_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY audit_log_staff_insert ON public.audit_log FOR INSERT TO jeeker_app WITH CHECK (((((((((action = 'id_document.approve'::text) AND (target_type = 'id_document'::text)) OR ((action = 'id_document.reject'::text) AND (target_type = 'id_document'::text))) OR ((action = 'certificate.approve'::text) AND (target_type = 'certificate'::text))) OR ((action = 'certificate.reject'::text) AND (target_type = 'certificate'::text))) OR ((action = 'job.release'::text) AND (target_type = 'job'::text))) OR ((action = 'job.remove'::text) AND (target_type = 'job'::text))) AND (EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])) AND (a.actor_id = audit_log.actor_id))))));


--
-- Name: audit_log audit_log_super_admin_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY audit_log_super_admin_select ON public.audit_log FOR SELECT TO jeeker_app USING (( SELECT (current_api_actor.is_active AND (current_api_actor.admin_level = 'super_admin'::public.admin_level))
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)));


--
-- Name: auth_identities; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auth_identities ENABLE ROW LEVEL SECURITY;

--
-- Name: blocks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

--
-- Name: blocks blocks_actor_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY blocks_actor_delete ON public.blocks FOR DELETE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = blocks.blocker_id)))));


--
-- Name: blocks blocks_actor_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY blocks_actor_insert ON public.blocks FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = blocks.blocker_id)))));


--
-- Name: blocks blocks_actor_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY blocks_actor_select ON public.blocks FOR SELECT TO jeeker_app USING ((blocker_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: booking_proof_photos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_proof_photos ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_proof_photos booking_proof_photos_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_proof_photos_insert ON public.booking_proof_photos FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM (public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
     JOIN public.bookings b ON ((b.worker_id = a.actor_id)))
  WHERE ((b.id = booking_proof_photos.booking_id) AND (b.status = 'funded'::public.booking_status) AND a.is_active AND (a.actor_id = booking_proof_photos.uploaded_by)))));


--
-- Name: booking_proof_photos booking_proof_photos_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_proof_photos_select ON public.booking_proof_photos FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM (public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
     JOIN public.bookings b ON (((a.actor_id = b.client_id) OR (a.actor_id = b.worker_id))))
  WHERE ((b.id = booking_proof_photos.booking_id) AND a.is_active))));


--
-- Name: booking_refunds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_refunds ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_refunds booking_refunds_party_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_refunds_party_select ON public.booking_refunds FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM (public.bookings b
     JOIN public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system) ON (((a.actor_id = b.client_id) OR (a.actor_id = b.worker_id))))
  WHERE ((b.id = booking_refunds.booking_id) AND a.is_active))));


--
-- Name: booking_refunds booking_refunds_system_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_refunds_system_insert ON public.booking_refunds FOR INSERT TO jeeker_system WITH CHECK (((EXISTS ( SELECT 1
   FROM public.bookings b
  WHERE ((b.id = booking_refunds.booking_id) AND (b.status = 'refunded'::public.booking_status) AND ((booking_refunds.requested_by = b.client_id) OR (booking_refunds.requested_by = b.worker_id)) AND (booking_refunds.currency = (b.currency)::text)))) AND ((amount_cents)::numeric = ( SELECT sum(l.amount_cents) AS sum
   FROM public.ledger_entries l
  WHERE ((l.booking_id = booking_refunds.booking_id) AND (l.type = 'refund'::public.ledger_type))))));


--
-- Name: booking_refunds booking_refunds_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_refunds_system_select ON public.booking_refunds FOR SELECT TO jeeker_system USING (true);


--
-- Name: booking_refunds booking_refunds_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_refunds_system_update ON public.booking_refunds FOR UPDATE TO jeeker_system USING ((status = 'pending'::text)) WITH CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])));


--
-- Name: bookings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

--
-- Name: bookings bookings_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bookings_api_insert ON public.bookings FOR INSERT TO jeeker_app WITH CHECK (((status = 'awaiting_payment'::public.booking_status) AND (funded_at IS NULL) AND (expires_at IS NOT NULL) AND (marked_done_at IS NULL) AND (auto_release_at IS NULL) AND (review_window_ends_at IS NULL) AND (EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_client AND (a.actor_id = bookings.client_id))))));


--
-- Name: bookings bookings_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bookings_api_select ON public.bookings FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.actor_id = ANY (ARRAY[bookings.client_id, bookings.worker_id])) OR (a.is_active AND (a.admin_level IS NOT NULL))))));


--
-- Name: bookings bookings_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bookings_api_update ON public.bookings FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = ANY (ARRAY[bookings.client_id, bookings.worker_id])) OR (a.admin_level = ANY (ARRAY['finance'::public.admin_level, 'super_admin'::public.admin_level]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = ANY (ARRAY[bookings.client_id, bookings.worker_id])) OR (a.admin_level = ANY (ARRAY['finance'::public.admin_level, 'super_admin'::public.admin_level])))))));


--
-- Name: bookings bookings_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bookings_system_select ON public.bookings FOR SELECT TO jeeker_system USING (true);


--
-- Name: bookings bookings_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bookings_system_update ON public.bookings FOR UPDATE TO jeeker_system USING (true) WITH CHECK (true);


--
-- Name: category_requirements; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.category_requirements ENABLE ROW LEVEL SECURITY;

--
-- Name: category_requirements category_requirements_active_actor_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY category_requirements_active_actor_read ON public.category_requirements FOR SELECT TO jeeker_app USING (( SELECT current_api_actor.is_active
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)));


--
-- Name: certificates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

--
-- Name: certificates certificates_moderator_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY certificates_moderator_select ON public.certificates FOR SELECT TO jeeker_app USING (( SELECT (current_api_actor.is_active AND (current_api_actor.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])))
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)));


--
-- Name: certificates certificates_moderator_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY certificates_moderator_update ON public.certificates FOR UPDATE TO jeeker_app USING (( SELECT (current_api_actor.is_active AND (current_api_actor.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])))
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)));


--
-- Name: certificates certificates_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY certificates_owner_insert ON public.certificates FOR INSERT TO jeeker_app WITH CHECK (((status = 'pending'::public.certificate_status) AND (EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = certificates.worker_id)))) AND (EXISTS ( SELECT 1
   FROM (public.category_requirements r
     JOIN public.offerings o ON ((o.category_id = r.category_id)))
  WHERE ((r.id = certificates.requirement_id) AND r.is_active AND (o.worker_id = certificates.worker_id))))));


--
-- Name: certificates certificates_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY certificates_owner_select ON public.certificates FOR SELECT TO jeeker_app USING ((worker_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: device_tokens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.device_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: device_tokens device_tokens_api_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY device_tokens_api_delete ON public.device_tokens FOR DELETE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.actor_id = device_tokens.user_id))));


--
-- Name: device_tokens device_tokens_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY device_tokens_api_insert ON public.device_tokens FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = device_tokens.user_id)))));


--
-- Name: device_tokens device_tokens_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY device_tokens_api_select ON public.device_tokens FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.actor_id = device_tokens.user_id))));


--
-- Name: device_tokens device_tokens_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY device_tokens_api_update ON public.device_tokens FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = device_tokens.user_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = device_tokens.user_id)))));


--
-- Name: device_tokens device_tokens_system_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY device_tokens_system_delete ON public.device_tokens FOR DELETE TO jeeker_system USING (true);


--
-- Name: device_tokens device_tokens_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY device_tokens_system_select ON public.device_tokens FOR SELECT TO jeeker_system USING (true);


--
-- Name: disputes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;

--
-- Name: disputes disputes_party_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY disputes_party_insert ON public.disputes FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM (public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
     JOIN public.bookings b ON ((b.id = disputes.booking_id)))
  WHERE (a.is_active AND (a.actor_id = disputes.raised_by) AND ((a.actor_id = b.client_id) OR (a.actor_id = b.worker_id)) AND (b.status = ANY (ARRAY['funded'::public.booking_status, 'marked_done'::public.booking_status]))))));


--
-- Name: disputes disputes_party_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY disputes_party_select ON public.disputes FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.is_active AND (a.admin_level IS NOT NULL)) OR (EXISTS ( SELECT 1
           FROM public.bookings b
          WHERE ((b.id = disputes.booking_id) AND ((a.actor_id = b.client_id) OR (a.actor_id = b.worker_id)))))))));


--
-- Name: disputes disputes_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY disputes_system_select ON public.disputes FOR SELECT TO jeeker_system USING (true);


--
-- Name: email_outbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: email_outbox email_outbox_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_outbox_system_select ON public.email_outbox FOR SELECT TO jeeker_system USING (true);


--
-- Name: email_outbox email_outbox_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_outbox_system_update ON public.email_outbox FOR UPDATE TO jeeker_system USING (true);


--
-- Name: id_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.id_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: id_documents id_documents_moderator_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY id_documents_moderator_select ON public.id_documents FOR SELECT TO jeeker_app USING (( SELECT (current_api_actor.is_active AND (current_api_actor.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])))
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)));


--
-- Name: id_documents id_documents_moderator_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY id_documents_moderator_update ON public.id_documents FOR UPDATE TO jeeker_app USING (( SELECT (current_api_actor.is_active AND (current_api_actor.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])))
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)));


--
-- Name: id_documents id_documents_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY id_documents_owner_insert ON public.id_documents FOR INSERT TO jeeker_app WITH CHECK (((status = 'pending'::public.id_document_status) AND (EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = id_documents.user_id))))));


--
-- Name: id_documents id_documents_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY id_documents_owner_select ON public.id_documents FOR SELECT TO jeeker_app USING ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: jobs jobs_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jobs_api_insert ON public.jobs FOR INSERT TO jeeker_app WITH CHECK (((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_client AND (a.actor_id = jobs.client_id)))) AND (EXISTS ( SELECT 1
   FROM public.categories c
  WHERE ((c.id = jobs.category_id) AND c.is_active AND ((jobs.status = 'in_review'::public.job_status) OR ((jobs.status = 'open'::public.job_status) AND (NOT c.needs_review))))))));


--
-- Name: jobs jobs_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jobs_api_select ON public.jobs FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.actor_id = jobs.client_id) OR (a.is_active AND (((jobs.status = 'open'::public.job_status) AND ((EXISTS ( SELECT 1
           FROM public.users c
          WHERE ((c.id = jobs.client_id) AND (c.suspended_at IS NULL)))) OR (EXISTS ( SELECT 1
           FROM public.bookings b
          WHERE ((b.job_id = jobs.id) AND (b.worker_id = a.actor_id) AND (b.status = 'awaiting_payment'::public.booking_status)))))) OR (a.admin_level IS NOT NULL) OR (EXISTS ( SELECT 1
           FROM public.bookings b
          WHERE ((b.job_id = jobs.id) AND (b.worker_id = a.actor_id) AND (b.funded_at IS NOT NULL) AND (b.status = ANY (ARRAY['funded'::public.booking_status, 'marked_done'::public.booking_status, 'completed'::public.booking_status, 'disputed'::public.booking_status])))))))))));


--
-- Name: jobs jobs_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jobs_api_update ON public.jobs FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = jobs.client_id) OR (a.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = jobs.client_id) OR (a.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])))))));


--
-- Name: jobs jobs_system_release; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jobs_system_release ON public.jobs FOR UPDATE TO jeeker_system USING (((status = 'filled'::public.job_status) AND (NOT (EXISTS ( SELECT 1
   FROM public.bookings b
  WHERE ((b.job_id = jobs.id) AND (b.status <> ALL (ARRAY['cancelled'::public.booking_status, 'refunded'::public.booking_status])))))))) WITH CHECK ((status = ANY (ARRAY['open'::public.job_status, 'cancelled'::public.job_status])));


--
-- Name: jobs jobs_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jobs_system_select ON public.jobs FOR SELECT TO jeeker_system USING (true);


--
-- Name: jobs jobs_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jobs_system_update ON public.jobs FOR UPDATE TO jeeker_system USING ((status = 'open'::public.job_status)) WITH CHECK ((status = 'filled'::public.job_status));


--
-- Name: ledger_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: ledger_entries ledger_entries_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ledger_entries_api_select ON public.ledger_entries FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.is_active AND (a.admin_level = ANY (ARRAY['finance'::public.admin_level, 'super_admin'::public.admin_level]))) OR (EXISTS ( SELECT 1
           FROM public.bookings b
          WHERE ((b.id = ledger_entries.booking_id) AND ((a.actor_id = b.client_id) OR (a.actor_id = b.worker_id)))))))));


--
-- Name: ledger_entries ledger_entries_system_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ledger_entries_system_insert ON public.ledger_entries FOR INSERT TO jeeker_system WITH CHECK (((type <> 'hold'::public.ledger_type) OR (NOT (EXISTS ( SELECT 1
   FROM public.unmatched_charges u
  WHERE (u.provider_event_id = ledger_entries.provider_event_id))))));


--
-- Name: ledger_entries ledger_entries_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ledger_entries_system_select ON public.ledger_entries FOR SELECT TO jeeker_system USING (true);


--
-- Name: messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

--
-- Name: messages messages_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY messages_api_insert ON public.messages FOR INSERT TO jeeker_app WITH CHECK (((sender_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))) AND (EXISTS ( SELECT 1
   FROM public.chat_thread(messages.application_id) thread(application_id, applied_at, job_id, title, other_id, is_client, writable)
  WHERE thread.writable))));


--
-- Name: messages messages_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY messages_api_select ON public.messages FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.chat_thread(messages.application_id) chat_thread(application_id, applied_at, job_id, title, other_id, is_client, writable))));


--
-- Name: money_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.money_config ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications notifications_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_api_insert ON public.notifications FOR INSERT TO jeeker_app WITH CHECK ((public.can_notify(user_id, kind, path) OR public.can_notify_id_document(user_id, kind, path, params)));


--
-- Name: notifications notifications_api_insert_certificate; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_api_insert_certificate ON public.notifications FOR INSERT TO jeeker_app WITH CHECK (public.can_notify_certificate(user_id, kind, path, params));


--
-- Name: notifications notifications_api_insert_job_review; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_api_insert_job_review ON public.notifications FOR INSERT TO jeeker_app WITH CHECK (public.can_notify_job_review(user_id, kind, path, params));


--
-- Name: notifications notifications_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_api_select ON public.notifications FOR SELECT TO jeeker_app USING ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: notifications notifications_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_api_update ON public.notifications FOR UPDATE TO jeeker_app USING (((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))) AND ( SELECT current_api_actor.is_active
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)))) WITH CHECK (((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))) AND ( SELECT current_api_actor.is_active
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: notifications notifications_system_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_system_insert ON public.notifications FOR INSERT TO jeeker_system WITH CHECK (true);


--
-- Name: offering_media; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.offering_media ENABLE ROW LEVEL SECURITY;

--
-- Name: offering_media offering_media_api_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offering_media_api_delete ON public.offering_media FOR DELETE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (EXISTS ( SELECT 1
           FROM public.offerings o
          WHERE ((o.id = offering_media.offering_id) AND (o.worker_id = a.actor_id))))))));


--
-- Name: offering_media offering_media_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offering_media_api_insert ON public.offering_media FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (EXISTS ( SELECT 1
           FROM public.offerings o
          WHERE ((o.id = offering_media.offering_id) AND (o.worker_id = a.actor_id))))))));


--
-- Name: offering_media offering_media_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offering_media_api_select ON public.offering_media FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active OR (EXISTS ( SELECT 1
           FROM public.offerings o
          WHERE ((o.id = offering_media.offering_id) AND (o.worker_id = a.actor_id))))))));


--
-- Name: offerings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.offerings ENABLE ROW LEVEL SECURITY;

--
-- Name: offerings offerings_api_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offerings_api_insert ON public.offerings FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = offerings.worker_id) AND (offerings.jobs_completed = 0) AND (offerings.rating_avg IS NULL) AND (offerings.cancellations = 0)))));


--
-- Name: offerings offerings_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offerings_api_select ON public.offerings FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active OR (a.actor_id = offerings.worker_id)))));


--
-- Name: offerings offerings_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offerings_api_update ON public.offerings FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = offerings.worker_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = offerings.worker_id)))));


--
-- Name: offerings offerings_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offerings_system_select ON public.offerings FOR SELECT TO jeeker_system USING (true);


--
-- Name: offerings offerings_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY offerings_system_update ON public.offerings FOR UPDATE TO jeeker_system USING (true) WITH CHECK (true);


--
-- Name: payout_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: payout_accounts payout_accounts_worker_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payout_accounts_worker_insert ON public.payout_accounts FOR INSERT TO jeeker_app WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = payout_accounts.user_id)))));


--
-- Name: payout_accounts payout_accounts_worker_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payout_accounts_worker_select ON public.payout_accounts FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = payout_accounts.user_id)))));


--
-- Name: payout_accounts payout_accounts_worker_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payout_accounts_worker_update ON public.payout_accounts FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = payout_accounts.user_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND a.is_worker AND (a.actor_id = payout_accounts.user_id)))));


--
-- Name: payouts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

--
-- Name: payouts payouts_system_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payouts_system_insert ON public.payouts FOR INSERT TO jeeker_system WITH CHECK (((EXISTS ( SELECT 1
   FROM public.bookings b
  WHERE ((b.id = payouts.booking_id) AND (b.status = 'refunded'::public.booking_status) AND (payouts.currency = (b.currency)::text)))) AND (amount_cents = ( SELECT l.amount_cents
   FROM public.ledger_entries l
  WHERE ((l.booking_id = payouts.booking_id) AND (l.type = 'release'::public.ledger_type))))));


--
-- Name: payouts payouts_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payouts_system_select ON public.payouts FOR SELECT TO jeeker_system USING (true);


--
-- Name: payouts payouts_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payouts_system_update ON public.payouts FOR UPDATE TO jeeker_system USING ((status = 'pending'::text)) WITH CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])));


--
-- Name: reconciliation_differences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reconciliation_differences ENABLE ROW LEVEL SECURITY;

--
-- Name: reconciliation_differences reconciliation_differences_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reconciliation_differences_staff_select ON public.reconciliation_differences FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (actor.is_active AND (actor.admin_level = ANY (ARRAY['finance'::public.admin_level, 'super_admin'::public.admin_level]))))));


--
-- Name: reconciliation_differences reconciliation_differences_system; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reconciliation_differences_system ON public.reconciliation_differences TO jeeker_system USING (true) WITH CHECK (true);


--
-- Name: reconciliation_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reconciliation_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: reconciliation_runs reconciliation_runs_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reconciliation_runs_staff_select ON public.reconciliation_runs FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (actor.is_active AND (actor.admin_level = ANY (ARRAY['finance'::public.admin_level, 'super_admin'::public.admin_level]))))));


--
-- Name: reconciliation_runs reconciliation_runs_system; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reconciliation_runs_system ON public.reconciliation_runs TO jeeker_system USING (true) WITH CHECK (true);


--
-- Name: reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

--
-- Name: reports reports_actor_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_actor_insert ON public.reports FOR INSERT TO jeeker_app WITH CHECK (((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND (a.actor_id = reports.reporter_id)))) AND ((target_job_id IS NULL) OR (public.report_job_is_own(target_job_id) IS FALSE))));


--
-- Name: reports reports_actor_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_actor_select ON public.reports FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.actor_id = reports.reporter_id) OR (a.is_active AND (a.admin_level IS NOT NULL))))));


--
-- Name: reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: reviews reviews_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_select ON public.reviews FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.actor_id IS NOT NULL) AND (reviews.visible OR (reviews.author_id = a.actor_id))))));


--
-- Name: sign_in_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sign_in_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: sign_in_attempts sign_in_attempts_system; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sign_in_attempts_system ON public.sign_in_attempts TO jeeker_system USING (true) WITH CHECK (true);


--
-- Name: support_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: support_requests support_requests_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY support_requests_owner_insert ON public.support_requests FOR INSERT TO jeeker_app WITH CHECK (((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE current_api_actor.is_active)) AND ((booking_id IS NULL) OR (EXISTS ( SELECT 1
   FROM public.bookings b
  WHERE ((b.id = support_requests.booking_id) AND ((b.client_id = support_requests.user_id) OR (b.worker_id = support_requests.user_id))))))));


--
-- Name: support_requests support_requests_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY support_requests_owner_select ON public.support_requests FOR SELECT TO jeeker_app USING ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: support_requests support_requests_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY support_requests_staff_select ON public.support_requests FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (current_api_actor.is_active AND (current_api_actor.admin_level = ANY (ARRAY['support'::public.admin_level, 'moderator'::public.admin_level, 'super_admin'::public.admin_level]))))));


--
-- Name: unmatched_charges; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.unmatched_charges ENABLE ROW LEVEL SECURITY;

--
-- Name: unmatched_charges unmatched_charges_system_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unmatched_charges_system_insert ON public.unmatched_charges FOR INSERT TO jeeker_system WITH CHECK ((NOT (EXISTS ( SELECT 1
   FROM public.ledger_entries l
  WHERE ((l.type = 'hold'::public.ledger_type) AND (l.provider_event_id = unmatched_charges.provider_event_id))))));


--
-- Name: unmatched_charges unmatched_charges_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unmatched_charges_system_select ON public.unmatched_charges FOR SELECT TO jeeker_system USING (true);


--
-- Name: unmatched_charges unmatched_charges_system_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unmatched_charges_system_update ON public.unmatched_charges FOR UPDATE TO jeeker_system USING ((status = 'pending'::text)) WITH CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])));


--
-- Name: user_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: user_settings user_settings_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_settings_owner_insert ON public.user_settings FOR INSERT TO jeeker_app WITH CHECK ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE current_api_actor.is_active)));


--
-- Name: user_settings user_settings_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_settings_owner_select ON public.user_settings FOR SELECT TO jeeker_app USING ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system))));


--
-- Name: user_settings user_settings_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_settings_owner_update ON public.user_settings FOR UPDATE TO jeeker_app USING ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE current_api_actor.is_active))) WITH CHECK ((user_id = ( SELECT current_api_actor.actor_id
   FROM public.current_api_actor() current_api_actor(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE current_api_actor.is_active)));


--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: users users_api_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_api_select ON public.users FOR SELECT TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE ((a.actor_id = users.id) OR a.is_active))));


--
-- Name: users users_api_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_api_update ON public.users FOR UPDATE TO jeeker_app USING ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = users.id) OR (a.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_active AND ((a.actor_id = users.id) OR (a.admin_level = ANY (ARRAY['moderator'::public.admin_level, 'super_admin'::public.admin_level])))))));


--
-- Name: users users_system_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_system_select ON public.users FOR SELECT TO jeeker_system USING (true);


--
-- PostgreSQL database dump complete
--

\unrestrict dbmate


--
-- Dbmate schema migrations
--

INSERT INTO public.schema_migrations (version) VALUES
    ('20261116090000'),
    ('20261208090000'),
    ('20261208090100'),
    ('20261208133429'),
    ('20261208233000'),
    ('20261209072642'),
    ('20261209111028'),
    ('20261209121503'),
    ('20261209134128'),
    ('20261209160507'),
    ('20261210003224'),
    ('20261210100000'),
    ('20261210141938'),
    ('20261211011837'),
    ('20261211071429'),
    ('20261211100000'),
    ('20261211120000'),
    ('20261212100000'),
    ('20261212110000'),
    ('20261212120000'),
    ('20261212130000'),
    ('20261212140000'),
    ('20261212141000'),
    ('20261212142000'),
    ('20261212150000'),
    ('20261212160000'),
    ('20261212170000'),
    ('20261212180000'),
    ('20261212190000'),
    ('20261212191000'),
    ('20261212200000'),
    ('20261212201000'),
    ('20261212202000'),
    ('20261212203000'),
    ('20261212204000'),
    ('20261213205437'),
    ('20261213224338'),
    ('20261214111629'),
    ('20261217174221'),
    ('20261218054241'),
    ('20261218114103'),
    ('20261219175032'),
    ('20261225120720'),
    ('20261225143035'),
    ('20261228062802'),
    ('20261228070500'),
    ('20261228084752'),
    ('20261228093500'),
    ('20261228101500'),
    ('20261228222500'),
    ('20261229082434'),
    ('20261229085312'),
    ('20261231011600'),
    ('20261231191500'),
    ('20270101150420'),
    ('20270102004759');

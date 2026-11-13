-- Apply after 001. Authenticated sessions receive scoped views and commands only.
begin;
create table jeeker.admins (
  account_id uuid primary key references jeeker.accounts,
  granted_at timestamptz not null default now()
);

-- Keep all existing reports and their resolution history. Only general queries
-- can omit a booking/profile target.
alter table jeeker.issue_reports
  drop constraint issue_reports_kind_check,
  drop constraint issue_reports_check,
  add check (kind in ('general','cancellation','refund','safety','quality','nonpayment','content')),
  add check (num_nonnulls(booking_id,profile_id) = case when kind='general' then 0 else 1 end);
create index issues_by_reporter on jeeker.issue_reports(reporter_id, opened_at desc);
create index open_issue_queue on jeeker.issue_reports(opened_at, id) where resolved_at is null;

create table jeeker.issue_replies (
  id bigint generated always as identity primary key,
  issue_id uuid not null references jeeker.issue_reports,
  author_id uuid not null references jeeker.accounts,
  from_admin boolean not null,
  body text not null check (btrim(body) <> ''),
  sent_at timestamptz not null default now()
);
create index issue_replies_by_issue on jeeker.issue_replies(issue_id,id);

-- New resolutions must name a current admin. Historical attribution survives
-- migration and later revocation of the resolver's admin membership.
create function jeeker.check_resolver() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op='UPDATE' then
    if (new.resolved_by,new.resolved_at,new.resolution) is not distinct from
       (old.resolved_by,old.resolved_at,old.resolution) then return new; end if;
    if old.resolved_at is not null then raise exception 'Query already resolved'; end if;
  end if;
  if new.resolved_by is not null and not exists
      (select from jeeker.admins where account_id=new.resolved_by) then
    raise exception 'Resolution requires an admin' using errcode='42501';
  end if;
  return new;
end $$;
create trigger check_resolver before insert or update of resolved_by,resolved_at,resolution
  on jeeker.issue_reports for each row execute function jeeker.check_resolver();

create schema jeeker_support;
revoke all on schema jeeker_support from public;
create function jeeker_support.is_admin() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists(select from jeeker.admins where account_id=(select auth.uid()))
$$;

-- Use explicit columns so new private fields cannot leak through these views.
create view jeeker_support.queries with (security_barrier=true) as
select id,reporter_id,kind,reason,booking_id,profile_id,opened_at,resolved_at,resolution
from jeeker.issue_reports
where reporter_id=(select auth.uid()) or (select jeeker_support.is_admin());

create view jeeker_support.replies with (security_barrier=true) as
select r.id,r.issue_id,r.author_id,r.from_admin,r.body,r.sent_at
from jeeker.issue_replies r join jeeker_support.queries q on q.id=r.issue_id;

create view jeeker_support.members with (security_barrier=true) as
select a.id,a.display_name,c.account_id is not null as is_client,
       w.account_id is not null as is_worker,ad.account_id is not null as is_admin,
       w.city,w.skills
from jeeker.accounts a
left join jeeker.clients c on c.account_id=a.id
left join jeeker.workers w on w.account_id=a.id
left join jeeker.admins ad on ad.account_id=a.id
where (select jeeker_support.is_admin());

create view jeeker_support.jobs with (security_barrier=true) as
select p.id as posting_id,p.client_id,p.title,p.city,p.category_id,p.description,
       o.id as occurrence_id,o.starts_at,o.ends_at,p.max_workers,o.occupied,o.cancelled
from jeeker.postings p left join jeeker.occurrences o on o.posting_id=p.id
where (select jeeker_support.is_admin());

create view jeeker_support.applicants with (security_barrier=true) as
select id,occurrence_id,worker_id,state,review_decision,submitted_at
from jeeker.applications where (select jeeker_support.is_admin());

create view jeeker_support.booking_payments with (security_barrier=true) as
select b.id as booking_id,b.application_id,b.occurrence_id,b.state,b.currency,
       b.worker_pay_minor,b.client_fee_minor,b.client_total_minor,p.collected_at,
       p.earned_minor,p.fee_minor,p.payout_state,p.paid_out_at
from jeeker.bookings b left join jeeker.payments p on p.booking_id=b.id
where (select jeeker_support.is_admin());

create view jeeker_support.refunds with (security_barrier=true) as
select id,booking_id,issue_id,work_minor,fee_minor,state,created_at
from jeeker.refunds where (select jeeker_support.is_admin());

create function jeeker_support.open_query(question text) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  member_id uuid := auth.uid();
  query_id uuid;
begin
  if member_id is null or not (exists(select from jeeker.clients where account_id=member_id)
    or exists(select from jeeker.workers where account_id=member_id)) then
    raise exception 'Client or worker membership required' using errcode='42501';
  end if;
  if nullif(btrim(question),'') is null then raise exception 'Enter a question'; end if;
  insert into jeeker.issue_reports(reporter_id,kind,reason)
    values(member_id,'general',question) returning id into query_id;
  return query_id;
end $$;

create function jeeker_support.reply(query_id uuid, message text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor uuid := auth.uid();
  admin boolean := jeeker_support.is_admin();
  closed_at timestamptz;
begin
  select resolved_at into closed_at from jeeker.issue_reports
    where id=query_id and (reporter_id=actor or admin) for update;
  if not found then raise exception 'Query unavailable' using errcode='42501'; end if;
  if closed_at is not null then raise exception 'Query already resolved'; end if;
  insert into jeeker.issue_replies(issue_id,author_id,from_admin,body)
    values(query_id,actor,admin,message);
end $$;

create function jeeker_support.resolve(query_id uuid, outcome text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not jeeker_support.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if nullif(btrim(outcome),'') is null then raise exception 'Enter a resolution'; end if;
  update jeeker.issue_reports set resolved_by=auth.uid(), resolved_at=clock_timestamp(), resolution=outcome
    where id=query_id and resolved_at is null;
  if not found then raise exception 'Query unavailable or already resolved'; end if;
end $$;

revoke all on all functions in schema jeeker_support from public;
revoke all on all tables in schema jeeker_support from public;
grant usage on schema jeeker_support to authenticated;
grant select on all tables in schema jeeker_support to authenticated;
grant execute on all functions in schema jeeker_support to authenticated;
commit;

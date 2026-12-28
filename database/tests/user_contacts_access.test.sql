begin;
select plan(38);
\ir core_access_fixture.sql

-- Distinct values, so that another person's value would show.
update users set first_name = 'Zintle', surname = 'Quagmire', photo_path = 'profile-photos/worker.jpg', id_verified = true,
  date_of_birth = '1991-02-03', payout_recipient = 'worker-token' where id = md5('worker')::uuid;
insert into users (id, phone, first_name, surname, date_of_birth, admin_level, suspended_at)
values (md5('suspended-staff')::uuid, 'test:suspended-staff', 'Sipho', 'Fixture', '1990-01-01', 'support', now());
insert into users (id, phone, first_name, surname, date_of_birth, is_client)
values (md5('loner')::uuid, 'test:loner', 'Loner', 'Fixture', '1990-01-01', true),
  (md5('no-number')::uuid, '', 'Nonumber', 'Fixture', '1990-01-01', true);
-- The lowest id has the last name, and 21 share the first one: an order by id alone or by name alone shows.
insert into users (id, phone, first_name, surname, date_of_birth)
select md5('many' || n)::uuid, 'test:many' || n, case n when 7 then 'ManypersonZ' else 'Manyperson' end, 'Fixture', '1990-01-01'
from generate_series(1, 22) as n;

-- What the actor reads of the worker's row.
create function pg_temp.worker_row(actor text)
returns table (first_name text, photo_path text, id_verified boolean) language plpgsql as $$
begin
  perform pg_temp.act_as(md5(actor)::uuid::text);
  return query select u.first_name, u.photo_path, u.id_verified from public.users u where u.id = md5('worker')::uuid;
end $$;

-- The first names that the actor's search gives.
create function pg_temp.found(actor text, p_id uuid, p_phone text, p_name text) returns text[] language plpgsql as $$
begin
  perform pg_temp.act_as(md5(actor)::uuid::text);
  return array(select f.first_name from public.admin_find_users(p_id, p_phone, p_name) f);
end $$;

set local role jeeker_app;
select pg_temp.act_as(md5('client')::uuid::text);

select throws_ok($$ select phone from users where id = md5('worker')::uuid $$, '42501', null, 'no request selects a phone number');
select throws_ok($$ select surname from users where id = md5('worker')::uuid $$, '42501', null, 'no request selects a surname');
select throws_ok($$ select * from users $$, '42501', null, 'no request selects every column');
select throws_ok($$ select id from users where phone = 'test:worker' $$, '42501', null, 'no condition on a phone number');
select throws_ok($$ select id from users where surname = 'Quagmire' $$, '42501', null, 'no condition on a surname');
select throws_ok($$ select id from users order by phone $$, '42501', null, 'no order by phone number');
select throws_ok($$ select id from users order by surname $$, '42501', null, 'no order by surname');
select throws_ok($$ update users set first_name = first_name where id = md5('client')::uuid returning phone $$,
  '42501', null, 'no phone number comes back from a write');
select throws_ok($$ update users set surname = 'Other' where id = md5('client')::uuid returning surname $$,
  '42501', null, 'no surname comes back from a write');

select results_eq(
  $$ select r.* from unnest(array['worker', 'client', 'loner', 'support', 'moderator', 'finance', 'super_admin'])
       with ordinality as a(actor, n), lateral pg_temp.worker_row(a.actor) r order by a.n $$,
  $$ select 'Zintle'::text, 'profile-photos/worker.jpg'::text, true from generate_series(1, 7) $$,
  'the owner, a client with an applicant, an unrelated account and all staff read the first name, photo path and ID mark');
select is_empty($$ select * from pg_temp.worker_row('suspended') $$, 'a suspended account reads no other photo path');
select results_eq($$ select id from users $$, $$ values (md5('suspended')::uuid) $$, 'a suspended account reads only its own row');
set local app.user_id = '';
select is_empty($$ select photo_path from users $$, 'no photo path without a user');
select is_empty($$ select * from public.current_user_private_fields() $$, 'no private fields without a user');

select pg_temp.act_as(md5('worker')::uuid::text);
select results_eq($$ select * from public.current_user_private_fields() $$,
  $$ values (date '1991-02-03', 'worker-token'::text, 'test:worker'::text, 'Quagmire'::text) $$,
  'the owner reads their four private values');
select pg_temp.act_as(md5('suspended')::uuid::text);
select results_eq($$ select * from public.current_user_private_fields() $$,
  $$ values (date '1990-01-01', null::text, 'test:suspended'::text, 'Fixture'::text) $$,
  'a suspended owner still reads their own values');

-- booking_contact_phone, as the API role first and then in every state.
select pg_temp.act_as(md5('client')::uuid::text);
select is(public.booking_contact_phone(md5('funded-job-booking')::uuid), 'test:worker', 'the client gets the worker''s number');
select pg_temp.act_as(md5('worker')::uuid::text);
select is(public.booking_contact_phone(md5('funded-job-booking')::uuid), 'test:client', 'the worker gets the client''s number');
reset role;

create function pg_temp.contact(actor text, booking text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(md5(actor)::uuid::text);
  return public.booking_contact_phone(md5(booking)::uuid);
end $$;

-- Puts the funded booking in any state: the guards and the ledger balance have their own tests.
create function pg_temp.contacts_in(p_status booking_status, paid boolean)
returns table (client text, worker text) language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.bookings set status = p_status, funded_at = case when paid then now() end
  where id = md5('funded-job-booking')::uuid;
  set local session_replication_role = origin;
  return query select pg_temp.contact('client', 'funded-job-booking'), pg_temp.contact('worker', 'funded-job-booking');
end $$;

select results_eq(
  $$ select s::text, c.* from unnest(enum_range(null::booking_status)) as s, lateral pg_temp.contacts_in(s, true) c
     order by s::text $$,
  $$ select status, case when shared then 'test:worker' end, case when shared then 'test:client' end
     from (values ('awaiting_payment', false), ('funded', true), ('marked_done', true), ('completed', true),
       ('disputed', true), ('cancelled', false), ('refunded', false)) as expected(status, shared)
     order by status $$,
  'each side gets the other''s number in the four paid statuses only');
select results_eq(
  $$ select c.* from unnest(array['funded', 'marked_done', 'completed', 'disputed']::booking_status[]) as s,
       lateral pg_temp.contacts_in(s, false) c $$,
  $$ select null::text, null::text from generate_series(1, 4) $$,
  'no number for a booking without a payment');

select results_eq($$ select * from pg_temp.contacts_in('funded', true) $$,
  $$ values ('test:worker'::text, 'test:client'::text) $$, 'the booking is paid again');
select is_empty(
  $$ select actor from unnest(array['stranger', 'support', 'moderator', 'finance', 'super_admin']) as actor
     where pg_temp.contact(actor, 'funded-job-booking') is not null $$,
  'no number for a third person or for staff who are no party');
-- Staff have no client or worker role. A booking from before stays theirs.
update users set admin_level = 'support', is_client = false, is_worker = false where id = md5('client')::uuid;
select is(pg_temp.contact('client', 'funded-job-booking'), 'test:worker', 'staff who are a party get the number');
select is(pg_temp.contact('suspended', 'suspended-booking'), null, 'no number for a suspended party');
select is(pg_temp.contact('client', 'suspended-booking'), 'test:suspended', 'the other side of a suspended party keeps the number');
select is(pg_temp.contact('client', 'unknown'), null, 'no number for an unknown booking');
update users set phone = 'erased:' || id, erased_at = now() where id = md5('suspended')::uuid;
select is(pg_temp.contact('client', 'suspended-booking'), null, 'no number of an erased worker');
update users set phone = 'erased:' || id, erased_at = now() where id = md5('client')::uuid;
select is(pg_temp.contact('worker', 'funded-job-booking'), null, 'no number of an erased client');

-- admin_find_users
set local role jeeker_app;
select is_empty(
  $$ select actor from unnest(array['support', 'moderator', 'finance', 'super_admin']) as actor
     where pg_temp.found(actor, md5('worker')::uuid, null, null) <> array['Zintle']
       or pg_temp.found(actor, null, 'test:worker', null) <> array['Zintle']
       or pg_temp.found(actor, null, null, 'zINT') <> array['Zintle']
       or pg_temp.found(actor, null, null, 'qUAG') <> array['Zintle'] $$,
  'all active staff find a person by id, whole number and the start of either name');
select pg_temp.act_as(md5('support')::uuid::text);
select results_eq($$ select * from public.admin_find_users(md5('worker')::uuid, null, null) $$,
  $$ values (md5('worker')::uuid, 'Zintle'::text, 'Quagmire'::text, 'test:worker'::text, false, true, true,
       null::admin_level, null::timestamptz, now()) $$,
  'the search gives the columns of the staff page');
select is_empty(
  $$ select term from unnest(array['test:work', '%', '_', 'Zin%', '_intle', 'intle', 'uagmire']) as term
     where pg_temp.found('support', null, term, null) <> '{}' or pg_temp.found('support', null, null, term) <> '{}' $$,
  'part of a number, the middle of a name and pattern signs find nobody');
select is_empty(
  $$ select actor, s.* from unnest(array['worker', 'loner', 'suspended-staff', 'unknown']) as actor,
       (values (md5('worker')::uuid, null, null), (null, 'test:worker', null), (null, null, 'Zintle')) as s (id, phone, name)
     where pg_temp.found(actor, s.id, s.phone, s.name) <> '{}' $$,
  'only active staff search, by id, by number and by name');
set local app.user_id = '';
select is_empty(
  $$ select f.* from (values (md5('worker')::uuid, null, null), (null, 'test:worker', null), (null, null, 'Zintle')) as s (id, phone, name),
       lateral public.admin_find_users(s.id, s.phone, s.name) f $$,
  'no search without a user');
select is(
  pg_temp.found('support', null, null, null) || pg_temp.found('support', null, '', null) || pg_temp.found('support', null, null, ''),
  '{}'::text[], 'nothing to search for finds nobody');
select pg_temp.act_as(md5('support')::uuid::text);
select results_eq($$ select id from public.admin_find_users(null, null, 'Manyperson') $$,
  $$ select id from users where starts_with(first_name, 'Manyperson') order by first_name, id limit 20 $$, '22 matches give the first 20, by name and then by id');

reset role;
select is_empty(
  $$ select r, fn from unnest(array['jeeker_readonly', 'jeeker_system']) as r,
       unnest(array['public.booking_contact_phone(uuid)', 'public.admin_find_users(uuid,text,text)']) as fn
     where has_function_privilege(r, fn, 'EXECUTE') $$,
  'only the API role runs the contact functions');
select set_eq(
  $$ select attname::text from pg_attribute where attrelid = 'public.users'::regclass and attnum > 0 and not attisdropped
       and not has_column_privilege('jeeker_app', attrelid, attnum, 'SELECT') $$,
  array['date_of_birth', 'payout_recipient', 'phone', 'surname', 'email', 'email_verified_at', 'pending_email', 'erased_at'],
  'the API role reads every other column of an account');

select results_eq(
  $$ select oid::regprocedure::text, prorows from pg_proc
     where oid in ('public.current_user_private_fields()'::regprocedure, 'public.admin_find_users(uuid,text,text)'::regprocedure) order by 1 $$,
  $$ values ('admin_find_users(uuid,text,text)', 20::real), ('current_user_private_fields()', 1) $$,
  'the planner expects the rows that the functions can return');

select * from finish();
rollback;

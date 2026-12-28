begin;
select no_plan();
\ir core_access_fixture.sql

-- Off the grid, and near the corner of a cell, where the public point is farthest away.
update public.jobs j set location = public.st_setsrid(public.st_makepoint(18.4149 + n.n * 0.0013, -33.9151 - n.n * 0.0017), 4326)
from (select id, row_number() over (order by id) as n from public.jobs) n where n.id = j.id;
update public.offerings set base_location = 'SRID=4326;POINT(18.4149 -33.9151)';
insert into public.offerings (id, worker_id, category_id, base_location, is_active)
values (md5('paused-offering')::uuid, md5('worker')::uuid, md5('extra-category')::uuid, 'SRID=4326;POINT(18.4172 -33.9178)', false);
update public.jobs set status = 'cancelled' where id = md5('vacant-job')::uuid;
insert into public.applications (id, job_id, worker_id, offering_id)
values (md5('unpaid-application')::uuid, md5('fresh-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid);
insert into public.bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
values (md5('unpaid-booking')::uuid, md5('fresh-job')::uuid, md5('unpaid-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now());

select is(
  (select count(*) from (
     select location as exact, public_location as public from public.jobs
     union all select base_location, public_base_location from public.offerings
   ) p
   where public.st_distance(exact, public) >= 800
      or abs(public.st_x(public::public.geometry) * 100 - round(public.st_x(public::public.geometry) * 100)) > 1e-6
      or abs(public.st_y(public::public.geometry) * 100 - round(public.st_y(public::public.geometry) * 100)) > 1e-6),
  0::bigint, 'every public point lies on the grid, less than 800 m from the exact one');

-- The columns the API role can select. A column added later stays closed, and an opened one fails here.
select is(
  (select array_agg(attname::text order by attname) from pg_attribute
    where attrelid = 'public.jobs'::regclass and attnum <> 0 and not attisdropped
      and has_column_privilege('jeeker_app', attrelid, attnum, 'select')),
  (select array_agg(c order by c) from unnest(array[
    'id', 'client_id', 'category_id', 'title', 'description', 'starts_at', 'country', 'price_cents', 'currency',
    'workers_needed', 'applicant_cap', 'accepting_applications', 'status', 'created_at', 'area', 'public_location']) c),
  'the API role selects exactly the open columns of jobs');
select is(
  (select array_agg(attname::text order by attname) from pg_attribute
    where attrelid = 'public.offerings'::regclass and attnum <> 0 and not attisdropped
      and has_column_privilege('jeeker_app', attrelid, attnum, 'select')),
  (select array_agg(c order by c) from unnest(array[
    'id', 'worker_id', 'category_id', 'rate_cents', 'currency', 'max_distance_km', 'availability', 'is_active',
    'jobs_completed', 'rating_avg', 'cancellations', 'created_at', 'public_base_location', 'xmax']) c),
  'the API role selects exactly the open columns of offerings');

select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot execute ' || f)
from unnest(array['jeeker_readonly', 'jeeker_system']) r,
     unnest(array['public.job_private_location(uuid)', 'public.own_offering_bases()']) f;

-- What the right people must read. Every job has its own point, none of them on the grid.
create temp table exact as select id, address, public.st_astext(location) as point from public.jobs;
grant select on exact to jeeker_app;
create function pg_temp.gets_exact_place(p_job text, p_label text) returns text language sql as $$
  select results_eq(
    format('select address, public.st_astext(location) from public.job_private_location(%L)', md5(p_job)::uuid),
    format('select address, point from exact where id = %L', md5(p_job)::uuid), p_label)
$$;

set local role jeeker_app;
select pg_temp.act_as(md5('client')::uuid::text);
select throws_ok('select address from public.jobs', '42501', null, 'the address cannot be selected');
select throws_ok('select location from public.jobs', '42501', null, 'the exact job point cannot be selected');
select throws_ok('select * from public.jobs', '42501', null, 'select * of jobs is refused');
select throws_ok($$ select id from public.jobs where address = 'Fixture' $$, '42501', null, 'the address cannot be a condition');
select throws_ok('select id from public.jobs where location is not null', '42501', null, 'the job point cannot be a condition');
select throws_ok('select id from public.jobs order by address', '42501', null, 'the address cannot order rows');
select throws_ok('select id from public.jobs order by location', '42501', null, 'the job point cannot order rows');
select throws_ok($$ update public.jobs set title = 'x' where id = md5('open-job')::uuid returning address $$,
  '42501', null, 'the address cannot come back from an update');
select throws_ok($$ update public.jobs set title = 'x' where id = md5('open-job')::uuid returning location $$,
  '42501', null, 'the job point cannot come back from an update');
select lives_ok('select id, title, area, status, public_location from public.jobs', 'the open job columns can be read');
select pg_temp.act_as(md5('worker')::uuid::text);
select throws_ok('select base_location from public.offerings', '42501', null, 'the exact base cannot be selected');
select throws_ok('select * from public.offerings', '42501', null, 'select * of offerings is refused');
select throws_ok('select id from public.offerings where base_location is not null', '42501', null, 'the base cannot be a condition');
select throws_ok('select id from public.offerings order by base_location', '42501', null, 'the base cannot order rows');
select throws_ok($$ update public.offerings set max_distance_km = 25 where id = md5('worker-offering')::uuid returning base_location $$,
  '42501', null, 'the base cannot come back from an update');
select lives_ok('select id, rate_cents, is_active, public_base_location from public.offerings', 'the open offering columns can be read');

select results_eq(
  'select offering_id from public.own_offering_bases() order by 1',
  $$ select md5(o)::uuid from unnest(array['worker-offering', 'paused-offering']) o order by 1 $$,
  'a worker reads the bases of their own active and paused offerings, and no others');
select is((select public.st_astext(base_location) from public.own_offering_bases() where offering_id = md5('paused-offering')::uuid),
  'POINT(18.4172 -33.9178)', 'the base is the exact one');
select pg_temp.act_as(md5('client')::uuid::text);
select is_empty('select * from public.own_offering_bases()', 'a client has no bases');
set local app.user_id = '';
select is_empty('select * from public.own_offering_bases()', 'no user has no bases');

-- job_private_location
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'no user gets no place');
select pg_temp.act_as(md5('client')::uuid::text);
select pg_temp.gets_exact_place('funded-job', 'the client of a job reads its exact place');
select pg_temp.gets_exact_place('vacant-job', 'also when the job is cancelled');
select is_empty($$ select * from public.job_private_location(md5('nobody')::uuid) $$, 'an unknown job has no place');
select pg_temp.act_as(md5('stranger')::uuid::text);
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'another client gets no place');
select pg_temp.act_as(md5('support')::uuid::text);
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'support gets no place');
select pg_temp.act_as(md5('moderator')::uuid::text);
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'a moderator gets no place');
select pg_temp.act_as(md5('finance')::uuid::text);
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'finance gets no place');
select pg_temp.act_as(md5('super_admin')::uuid::text);
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'a super admin gets no place');
select pg_temp.act_as(md5('suspended')::uuid::text);
select pg_temp.gets_exact_place('suspended-job', 'a suspended client still reads the place of their own job');
select is_empty($$ select * from public.job_private_location(md5('suspended-booking-job')::uuid) $$,
  'a suspended worker with a paid booking gets no place');

select pg_temp.act_as(md5('worker')::uuid::text);
select is_empty($$ select * from public.job_private_location(md5('open-job')::uuid) $$, 'a worker who applied gets no place');
select is_empty($$ select * from public.job_private_location(md5('fresh-job')::uuid) $$, 'no place while payment is awaited');
select pg_temp.gets_exact_place('funded-job', 'a funded worker gets the exact place');
select pg_temp.gets_exact_place('disputed-job', 'and while the booking is disputed');
select is_empty($$ select * from public.job_private_location(md5('refunded-job')::uuid) $$, 'no place after a refund');

reset role;
update public.bookings set funded_at = null where id in (md5('funded-job-booking')::uuid, md5('disputed-job-booking')::uuid);
update public.bookings set funded_at = now() where id = md5('unpaid-booking')::uuid;
set local role jeeker_app;
select is_empty($$ select * from public.job_private_location(md5('fresh-job')::uuid) $$, 'a payment time alone gives no place while payment is awaited');
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'funded without a payment time gives no place');
select is_empty($$ select * from public.job_private_location(md5('disputed-job')::uuid) $$, 'disputed without a payment time gives no place');

reset role;
update public.bookings set funded_at = now() where id = md5('disputed-job-booking')::uuid;
update public.bookings set status = 'marked_done', marked_done_at = now() where id = md5('funded-job-booking')::uuid;
set local role jeeker_app;
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'marked done without a payment time gives no place');

reset role;
update public.bookings set funded_at = now() where id = md5('funded-job-booking')::uuid;
set local role jeeker_app;
select pg_temp.gets_exact_place('funded-job', 'a worker who marked the job done still gets it');

reset role;
insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'place-release'),
       (md5('funded-job-booking')::uuid, 'fee', 1500, 'ZAR', 'place-fee'),
       (md5('cancel-job-booking')::uuid, 'refund', 11500, 'ZAR', 'place-refund');
update public.bookings set status = 'completed' where id = md5('funded-job-booking')::uuid;
update public.bookings set status = 'cancelled' where id = md5('cancel-job-booking')::uuid;
set local role jeeker_app;
select is_empty($$ select * from public.job_private_location(md5('funded-job')::uuid) $$, 'no place once the job is completed');
select is_empty($$ select * from public.job_private_location(md5('cancel-job')::uuid) $$, 'no place once the booking is cancelled');

-- Changes. A client names only what changes.
select pg_temp.act_as(md5('client')::uuid::text);
select lives_ok($$ update public.jobs set address = '2 New Road' where id = md5('open-job')::uuid $$, 'a client changes only the address');
select lives_ok($$ update public.jobs set location = 'SRID=4326;POINT(18.4612 -33.9512)' where id = md5('open-job')::uuid $$,
  'a client changes only the point');
select results_eq(
  $$ select p.address, public.st_astext(p.location), public.st_astext(j.public_location)
     from public.jobs j cross join public.job_private_location(j.id) p where j.id = md5('open-job')::uuid $$,
  $$ values ('2 New Road', 'POINT(18.4612 -33.9512)', 'POINT(18.46 -33.95)') $$,
  'both changes are saved and the public point follows');

-- Staff. Releasing alone is allowed, so only the named place can refuse these.
select pg_temp.act_as(md5('moderator')::uuid::text);
select throws_ok($$ update public.jobs set address = 'Fixture', status = 'open' where id = md5('closed-job')::uuid $$,
  '42501', null, 'a moderator cannot name the right address');
select throws_ok($$ update public.jobs set address = 'A guess', status = 'open' where id = md5('closed-job')::uuid $$,
  '42501', null, 'a moderator cannot name a wrong address');
select throws_ok(
  format($$ update public.jobs set location = 'SRID=4326;%s', status = 'open' where id = md5('closed-job')::uuid $$, (select point from exact where id = md5('closed-job')::uuid)),
  '42501', null, 'a moderator cannot name the right point');
select throws_ok($$ update public.jobs set location = 'SRID=4326;POINT(1 1)', status = 'open' where id = md5('closed-job')::uuid $$,
  '42501', null, 'a moderator cannot name a wrong point');
select lives_ok($$ update public.jobs set status = 'open' where id = md5('closed-job')::uuid $$,
  'a moderator releases a held job whose point is not on the grid');
reset role;
select is((select status::text from public.jobs where id = md5('closed-job')::uuid), 'open', 'the job is released');

-- No statistics about the exact points.
analyze public.jobs;
analyze public.offerings;
select is(
  (select count(*) from pg_statistic s join pg_attribute a on a.attrelid = s.starelid and a.attnum = s.staattnum
    where a.attrelid = t::regclass and a.attname = c),
  n, t || '.' || c || ' has ' || n || ' row in pg_statistic')
from (values ('public.jobs', 'location', 0::bigint), ('public.offerings', 'base_location', 0),
             ('public.jobs', 'public_location', 1), ('public.offerings', 'public_base_location', 1)) v(t, c, n);

select results_eq(
  $$ select oid::regprocedure::text, prorows from pg_proc
     where oid in ('public.job_private_location(uuid)'::regprocedure, 'public.own_offering_bases()'::regprocedure) order by 1 $$,
  $$ values ('job_private_location(uuid)', 1::real), ('own_offering_bases()', 10) $$,
  'the planner expects a few rows, not the 1,000 it assumes by itself');

-- Erasing an account moves both points.
insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker)
values (md5('erasable')::uuid, 'test:erasable', 'Private', 'Name', '1990-04-25', true, true);
insert into public.offerings (id, worker_id, category_id, base_location)
values (md5('erasable-offering')::uuid, md5('erasable')::uuid, md5('category')::uuid, 'SRID=4326;POINT(18.4172 -33.9178)');
insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
values (md5('erasable-job')::uuid, md5('erasable')::uuid, md5('category')::uuid, 'Private', 'Private', now() + interval '7 days',
        'SRID=4326;POINT(18.4172 -33.9178)', 'Private address', 10000, 'open');
set local role jeeker_system;
select ok(public.create_account_session(md5('erasable')::uuid, repeat('a', 64)), 'a session is made');
select is((select state from public.begin_account_erasure(repeat('a', 64), repeat('1', 64))), 'pending', 'the account is erased');
reset role;
select is((select public.st_astext(public_location) from public.jobs where id = md5('erasable-job')::uuid),
  'POINT(0 0)', 'the public point of an erased job moved');
select is((select public.st_astext(public_base_location) from public.offerings where id = md5('erasable-offering')::uuid),
  'POINT(0 0)', 'the public base of an erased worker moved');

select * from finish();
rollback;

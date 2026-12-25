begin;
select plan(28);
\ir core_access_fixture.sql

insert into applications (id, job_id, worker_id, offering_id)
values (md5('vacant-job-application')::uuid, md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid);

insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
values (md5('vacant-job-booking')::uuid, md5('vacant-job')::uuid, md5('vacant-job-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'awaiting_payment', now());

set local role jeeker_app;

-- SELECT
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('open-job')::uuid $$,
  'an active actor can see open jobs'
);
select isnt_empty(
  $$ select 1 from jobs where id = md5('funded-job')::uuid $$,
  'the worker on a qualifying hire can see a filled job'
);
select is_empty(
  $$ select 1 from jobs where id = md5('refunded-job')::uuid $$,
  'a refunded hire does not grant job access'
);
select is_empty(
  $$ select 1 from jobs where id = md5('closed-job')::uuid $$,
  'an unrelated worker cannot see a closed job'
);
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('closed-job')::uuid $$,
  'the client can see their own closed job'
);
set local app.system = 'off';
select set_config('app.user_id', md5('support')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('closed-job')::uuid $$,
  'case admins can see a closed job'
);

-- INSERT
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select lives_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
     values (md5('client')::uuid, md5('category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000) $$,
  'a client can post a job under their own ID'
);
select throws_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
     values (md5('stranger')::uuid, md5('category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000) $$,
  '42501', null, 'a client cannot post under another ID'
);
select throws_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents, status)
     values (md5('client')::uuid, md5('extra-category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'open') $$,
  '42501', null, 'a review-required category cannot be posted open'
);
select throws_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents, status)
     values (md5('client')::uuid, md5('category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'filled') $$,
  '42501', null, 'a client cannot insert a filled job'
);
select lives_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents, status)
     values (md5('client')::uuid, md5('extra-category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'in_review') $$,
  'a client can submit a job for review'
);
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
     values (md5('worker')::uuid, md5('category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000) $$,
  '42501', null, 'a worker without the client role cannot post'
);

-- UPDATE
select ok(has_column_privilege(current_user, 'public.jobs', 'area', 'UPDATE'),
  'the app role can update the public area column');
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ update jobs set title = 'Edited' where id = md5('closed-job')::uuid returning id $$,
  'the job owner can edit the job'
);
select throws_ok(
  $$ update jobs set status = 'open' where id = md5('closed-job')::uuid $$,
  '42501', null, 'a client cannot release a job held for review'
);
select throws_ok(
  $$ update jobs set status = 'filled' where id = md5('open-job')::uuid $$,
  '42501', null, 'a client cannot fill a job'
);
select throws_ok(
  $$ update jobs set status = 'completed' where id = md5('open-job')::uuid $$,
  '42501', null, 'a client cannot complete a job'
);
select throws_ok(
  $$ update jobs set price_cents = 11000 where id = md5('funded-job')::uuid $$,
  '42501', null, 'a client cannot change the price after booking'
);
select throws_ok(
  $$ update jobs set currency = 'USD' where id = md5('funded-job')::uuid $$,
  '42501', null, 'a client cannot change the currency after booking'
);
select throws_ok(
  $$ update jobs set starts_at = starts_at + interval '1 hour' where id = md5('funded-job')::uuid $$,
  '42501', null, 'a client cannot change the start time after booking'
);
select throws_ok(
  $$ update jobs set price_cents = 11000 where id = md5('vacant-job')::uuid $$,
  '42501', null, 'a client cannot change the price while a booking awaits payment'
);
select throws_ok(
  $$ update jobs set price_cents = 11000 where id = md5('disputed-job')::uuid $$,
  '42501', null, 'a client cannot change the price while a booking is disputed'
);
reset role;
update bookings set status = 'cancelled' where id = md5('vacant-job-booking')::uuid;
set local role jeeker_app;
select isnt_empty(
  $$ update jobs set price_cents = 11000, starts_at = starts_at + interval '1 hour' where id = md5('vacant-job')::uuid returning id $$,
  'a client can change the price and start time after payment expires'
);
select isnt_empty(
  $$ update jobs set price_cents = 11000, starts_at = starts_at + interval '1 hour' where id = md5('refunded-job')::uuid returning id $$,
  'a client can change the price and start time after a refund'
);
set local app.system = 'off';
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ update jobs set title = 'Edited' where id = md5('open-job')::uuid returning id $$,
  'an unrelated client cannot edit a visible job'
);
set local app.system = 'off';
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select isnt_empty(
  $$ update jobs set status = 'open' where id = md5('closed-job')::uuid returning id $$,
  'a moderator can release a job held for review'
);
set local app.system = 'off';
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is_empty(
  $$ update jobs set status = 'cancelled' where id = md5('open-job')::uuid returning id $$,
  'finance cannot moderate jobs'
);

select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ update jobs set status = 'cancelled' where id = md5('fresh-job')::uuid returning id $$,
  'the owner can cancel an open job'
);

select * from finish();
rollback;

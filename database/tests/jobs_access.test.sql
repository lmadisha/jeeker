begin;
select plan(38);
\ir core_access_fixture.sql

insert into applications (id, job_id, worker_id, offering_id)
values (md5('vacant-job-application')::uuid, md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid);

insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
values (md5('vacant-job-booking')::uuid, md5('vacant-job')::uuid, md5('vacant-job-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'awaiting_payment', now());

insert into offerings (id, worker_id, category_id, base_location)
values (md5('stranger-offering')::uuid, md5('stranger')::uuid, md5('category')::uuid, 'SRID=4326;POINT(18.42 -33.92)');
insert into applications (id, job_id, worker_id, offering_id) values
  (md5('fresh-job-application')::uuid, md5('fresh-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid),
  (md5('other-worker-application')::uuid, md5('funded-job')::uuid, md5('stranger')::uuid, md5('stranger-offering')::uuid);
update applications set status = 'hired' where id = md5('funded-job-application')::uuid;
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
values (md5('fresh-job-ended-booking')::uuid, md5('fresh-job')::uuid, md5('fresh-job-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'cancelled', now());

set local role jeeker_app;

-- SELECT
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
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('closed-job')::uuid $$,
  'the client can see their own closed job'
);
select set_config('app.user_id', md5('support')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('closed-job')::uuid $$,
  'case admins can see a closed job'
);
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is_empty(
  $$ select 1 from jobs where id = md5('suspended-job')::uuid $$,
  'a worker cannot see an open job posted by a suspended client'
);
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('suspended-job')::uuid $$,
  'a moderator can see an open job posted by a suspended client'
);
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('suspended-job')::uuid $$,
  'a suspended client can see their own open job'
);
reset role;
update users set suspended_at = null where id = md5('suspended')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ select 1 from jobs where id = md5('suspended-job')::uuid $$,
  'a worker can see the open job once the client is restored'
);

-- Suspending a client hides their open jobs, but bookings that exist go on.
reset role;
update users set suspended_at = now() where id = md5('client')::uuid;
set local role jeeker_app;
select results_eq(
  $$ select id from jobs where client_id = md5('client')::uuid order by id $$,
  $$ select md5(job)::uuid from unnest(array['vacant-job', 'funded-job', 'disputed-job', 'cancel-job']) job order by 1 $$,
  'the hired worker still sees the jobs of their unpaid, paid and disputed bookings, and not the job of an ended one'
);
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ select 1 from jobs where client_id = md5('client')::uuid $$,
  'a worker without a booking sees no job of the suspended client'
);
reset role;
update users set suspended_at = null where id = md5('client')::uuid;
set local role jeeker_app;

-- INSERT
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
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
     values (md5('worker')::uuid, md5('category')::uuid, 'New job', 'Fixture', now(), 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000) $$,
  '42501', null, 'a worker without the client role cannot post'
);

-- UPDATE
select ok(has_column_privilege(current_user, 'public.jobs', 'area', 'UPDATE'),
  'the app role can update the public area column');
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ update jobs set title = 'Edited' where id = md5('closed-job')::uuid returning id $$,
  'the job owner can edit the job'
);
-- A category without review, so that only the missing column right can refuse.
reset role;
insert into categories (id, name) values (md5('plain-category')::uuid, 'Plain access test category');
set local role jeeker_app;
select throws_ok(
  $$ update jobs set category_id = md5('plain-category')::uuid where id = md5('open-job')::uuid $$,
  '42501', null, 'a client cannot change the category of their job'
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
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ update jobs set title = 'Edited' where id = md5('open-job')::uuid returning id $$,
  'an unrelated client cannot edit a visible job'
);
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select isnt_empty(
  $$ update jobs set status = 'open' where id = md5('closed-job')::uuid returning id $$,
  'a moderator can release a job held for review'
);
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
select is((select status::text from applications where id = md5('fresh-job-application')::uuid),
  'closed', 'cancelling an open job as its client closes the pending application');

set local role jeeker_system;
set local app.user_id = '';
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('funded-job-booking')::uuid, 'refund', 11500, 'ZAR', 'client-cancellation-refund');
update bookings set status = 'cancelled' where id = md5('funded-job-booking')::uuid;
select isnt_empty(
  $$ update jobs set status = 'cancelled' where id = md5('funded-job')::uuid returning id $$,
  'system can end a filled job after the client cancels the hire'
);
select is((select status::text from applications where id = md5('other-worker-application')::uuid),
  'closed', 'ending a filled job closes another worker''s pending application');

select * from finish();
rollback;

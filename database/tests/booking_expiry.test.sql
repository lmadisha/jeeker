begin;
select plan(20);
\ir core_access_fixture.sql

with expiry_jobs as (
  insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
  select md5(scenario)::uuid, md5('client')::uuid, md5('category')::uuid, scenario, 'Fixture', now(),
         'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'open'
  from unnest(array['future-expiry', 'cancelled-expiry', 'poison-expiry']) scenario
  returning id, title
)
insert into applications (id, job_id, worker_id, offering_id)
select md5(title || '-application')::uuid, id, md5('worker')::uuid, md5('worker-offering')::uuid
from expiry_jobs;

-- The admin fixture bypasses the app insert trigger to reproduce a legacy row.
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at, created_at)
values (md5('cancelled-expiry-booking')::uuid, md5('cancelled-expiry')::uuid,
        md5('cancelled-expiry-application')::uuid, md5('client')::uuid, md5('worker')::uuid,
        10000, 1500, 'ZAR', now(), now() - interval '1 hour');
-- Execute the migration's backfill without rolling back the schema around unrelated fixtures.
\set expiry_backfill `sed -n '/^update public[.]bookings$/,/;$/p' database/migrations/20261210141938_expire_unpaid_bookings.sql`
:expiry_backfill
select is((select expires_at from bookings where id = md5('cancelled-expiry-booking')::uuid),
  now() - interval '30 minutes', 'the migration backfills old unpaid bookings from their creation time');

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
values (md5('open-job-booking')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now());
select is((select expires_at from bookings where id = md5('open-job-booking')::uuid),
  now() + interval '30 minutes', 'hire sets the payment deadline');
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at, expires_at)
values (md5('future-expiry-booking')::uuid, md5('future-expiry')::uuid, md5('future-expiry-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now(), now());
select is((select expires_at from bookings where id = md5('future-expiry-booking')::uuid),
  now() + interval '30 minutes', 'hire overwrites a caller-supplied deadline');
select throws_ok(
  $$update bookings set expires_at = now() where id = md5('open-job-booking')::uuid$$,
  '42501', null, 'app cannot update the deadline'
);
select throws_ok('select public.expire_unpaid_bookings()', '42501', null, 'app cannot execute the expiry sweep');
select throws_ok('select public.booking_payment_window_minutes()', '42501', null, 'app cannot read the payment window function');
reset role;

set local role jeeker_system;
select throws_ok('select public.expire_unpaid_bookings()', '42501', null, 'system cannot execute the expiry sweep');
reset role;

insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at, expires_at)
values (md5('poison-expiry-booking')::uuid, md5('poison-expiry')::uuid, md5('poison-expiry-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now(), now() - interval '1 minute');
update bookings set status = 'cancelled' where id = md5('cancelled-expiry-booking')::uuid;
update bookings set expires_at = now() where id in (md5('open-job-booking')::uuid, md5('funded-job-booking')::uuid);

-- Force only the first due row to fail its status update.
alter table bookings add constraint test_reject_poison_expiry
  check (id <> md5('poison-expiry-booking')::uuid or status <> 'cancelled') not valid;

select 'set local role jeeker_migrator' where exists (select from pg_roles where rolname = 'jeeker_migrator')
\gexec
select lives_ok('select public.expire_unpaid_bookings()', 'the scheduler skips a row that fails to cancel');
reset role;
select is((select status::text from bookings where id = md5('poison-expiry-booking')::uuid),
  'awaiting_payment', 'the failed cancellation rolls back');
select is((select status::text from bookings where id = md5('open-job-booking')::uuid),
  'cancelled', 'the booking is cancelled at its deadline');
select is((select status::text from bookings where id = md5('future-expiry-booking')::uuid),
  'awaiting_payment', 'a future booking is untouched');
select is((select status::text from bookings where id = md5('funded-job-booking')::uuid),
  'funded', 'a funded booking is untouched');
select is((select status::text from bookings where id = md5('cancelled-expiry-booking')::uuid),
  'cancelled', 'a cancelled booking is untouched');
select is((select count(*) from ledger_entries where booking_id = md5('open-job-booking')::uuid),
  0::bigint, 'the sweep writes no ledger entries');
select is((select status::text from applications where id = md5('open-job-application')::uuid),
  'pending', 'the application stays pending');
set local role jeeker_app;
select lives_ok(
  $$insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
    values (md5('open-job-rehire')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
            md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now())$$,
  'the client can hire the same application again'
);
select is((select status::text from bookings where id = md5('open-job-rehire')::uuid),
  'awaiting_payment', 'the replacement booking is payable');
select is((select status::text from bookings where id = md5('open-job-booking')::uuid),
  'cancelled', 'the original booking stays cancelled after rehiring');
reset role;

-- Isolate the application index from the existing live-per-job index.
drop index public.bookings_one_live_per_job;
set local role jeeker_app;
select throws_ok(
  $$insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
    values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
            md5('worker')::uuid, 10000, 1500, 'ZAR', now())$$,
  '23505', 'duplicate key value violates unique constraint "bookings_one_live_per_application"',
  'the same application cannot have two live bookings'
);
reset role;

select * from skip('pg_cron is absent', 1) where to_regclass('cron.job') is null;
select format($test$
  select is((select schedule from cron.job where jobname = 'jeeker-expire-unpaid' and active
    and command = 'select public.expire_unpaid_bookings()'),
    '* * * * *', 'expiry cron is registered every minute');
$test$) where to_regclass('cron.job') is not null
\gexec
select * from finish();
rollback;

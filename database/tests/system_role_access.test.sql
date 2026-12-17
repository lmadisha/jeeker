begin;
select plan(35);
\ir core_access_fixture.sql

select ok(
  (select rolcanlogin from pg_roles where rolname = 'jeeker_system'),
  'the system role exists and can log in'
);

insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
values (md5('open-job-booking')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now());

-- Each invalid funding attempt needs its own booking now that holds are unique.
insert into applications (id, job_id, worker_id, offering_id)
select md5(job || '-application')::uuid, md5(job)::uuid, md5('worker')::uuid, md5('worker-offering')::uuid
from (values ('fresh-job'), ('vacant-job')) as jobs(job);

insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
select md5(job || '-booking')::uuid, md5(job)::uuid, md5(job || '-application')::uuid,
       md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', now()
from (values ('fresh-job'), ('vacant-job')) as jobs(job);

set local role jeeker_app;
select set_config('app.user_id', '', true), set_config('app.system', 'on', true);
select is_empty(
  $$ select id from bookings where id = md5('open-job-booking')::uuid $$,
  'app system context cannot read the booking'
);
select is_empty(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid returning id $$,
  'app system context cannot fund the booking'
);
select is_empty(
  $$ update bookings set funded_at = now() where id = md5('open-job-booking')::uuid returning id $$,
  'app system context cannot set the funded timestamp'
);
select is_empty(
  $$ update bookings set expires_at = now() where id = md5('open-job-booking')::uuid returning id $$,
  'app system context cannot set the expiry'
);
select is_empty(
  $$ select id from applications where id = md5('open-job-application')::uuid $$,
  'app system context cannot read the application'
);
select is_empty(
  $$ update applications set status = 'hired' where id = md5('open-job-application')::uuid returning id $$,
  'app system context cannot record a hire'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency)
     values (md5('open-job-booking')::uuid, 'hold', 11500, 'ZAR') $$,
  '42501', null, 'app system context cannot append to the ledger'
);

select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents,
                           fee_cents, currency, original_starts_at)
     values (md5('other-job')::uuid, md5('other-job-application')::uuid, md5('stranger')::uuid,
             md5('worker')::uuid, 10000, 1500, 'ZAR', now()) $$,
  '42501', null, 'app system context cannot insert a booking'
);
select set_config('app.user_id', md5('client')::uuid::text, true), set_config('app.system', 'off', true);
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid $$,
  '42501', null, 'a booking party cannot fund the booking'
);
select throws_ok(
  $$ update bookings set funded_at = now() where id = md5('open-job-booking')::uuid $$,
  '42501', null, 'a booking party cannot set the funded timestamp'
);

set local role jeeker_migrator;
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid $$,
  '23514', null, 'the table owner cannot fund without a hold'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents,
                           fee_cents, currency, status, original_starts_at)
     values (md5('other-job')::uuid, md5('other-job-application')::uuid, md5('stranger')::uuid,
             md5('worker')::uuid, 10000, 1500, 'ZAR', 'funded', now()) $$,
  '23514', null, 'the table owner cannot insert a funded booking'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency)
     values (md5('open-job-booking')::uuid, 'hold', 11500, 'USD') $$,
  '23514', null, 'the table owner cannot insert a hold in the wrong currency'
);

set local role jeeker_system;
select set_config('app.system', 'off', true);
select isnt_empty(
  $$ select id from jobs where id = md5('open-job')::uuid $$,
  'the system role can read jobs without a system flag'
);
select isnt_empty(
  $$ update jobs set status = 'filled' where id = md5('open-job')::uuid returning id $$,
  'the system role can fill a job'
);
select is_empty(
  $$ update jobs set status = 'open' where id = md5('open-job')::uuid returning id $$,
  'the system role cannot reopen a filled job'
);
select throws_ok(
  $$ update jobs set status = 'cancelled' where id = md5('paused-job')::uuid $$,
  '42501', null, 'the system role cannot cancel an open job'
);
select throws_ok(
  $$ update jobs set price_cents = 11000 where id = md5('open-job')::uuid $$,
  '42501', null, 'the system role cannot change a job price'
);
select throws_ok(
  $$ update jobs set title = 'Changed title' where id = md5('open-job')::uuid $$,
  '42501', null, 'the system role cannot change a job title'
);
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid $$,
  '23514', null, 'the system role cannot fund without a hold'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('open-job-booking')::uuid, 'hold', 11500, 'USD', 'wrong-currency') $$,
  '23514', null, 'the system role cannot insert a hold in the wrong currency'
);
insert into ledger_entries (booking_id, type, amount_cents, currency)
values (md5('fresh-job-booking')::uuid, 'hold', 11500, 'ZAR');
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('fresh-job-booking')::uuid $$,
  '23514', null, 'a hold with no provider event cannot fund the booking'
);
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('vacant-job-booking')::uuid, 'hold', 10000, 'ZAR', 'wrong-amount');
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('vacant-job-booking')::uuid $$,
  '23514', null, 'a hold without the fee cannot fund the booking'
);
select isnt_empty(
  $$ select 1 from ledger_entries
     where booking_id = md5('funded-job-booking')::uuid and type = 'hold'
       and provider_event_id is not null and amount_cents = 11500 and currency = 'ZAR' $$,
  'another booking has a verified hold for the same total'
);
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid $$,
  '23514', null, 'a hold for another booking cannot fund this booking'
);
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('open-job-booking')::uuid, 'hold', 11500, 'ZAR', 'verified-hold');
select isnt_empty(
  $$ update bookings set status = 'funded', funded_at = now()
     where id = md5('open-job-booking')::uuid returning id $$,
  'the system role can fund with a matching verified hold'
);
select is(
  (select status::text from bookings where id = md5('open-job-booking')::uuid),
  'funded', 'the booking is funded'
);
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('open-job-booking')::uuid, 'refund', 11500, 'ZAR', 'verified-refund');
update bookings set status = 'cancelled' where id = md5('open-job-booking')::uuid;
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid $$,
  '23514', null, 'a cancelled booking cannot be funded again from its old hold'
);
select isnt_empty(
  $$ select id from ledger_entries where provider_event_id = 'verified-hold' $$,
  'the system role can read the ledger'
);
select throws_ok($$ select phone from users $$, '42501', null, 'system cannot read the phone column');
select throws_ok(
  $$ update bookings set price_cents = 1 where id = md5('open-job-booking')::uuid $$,
  '42501', null, 'system cannot edit booking prices'
);
select throws_ok(
  $$ update ledger_entries set amount_cents = 1 where provider_event_id = 'verified-hold' $$,
  '42501', null, 'system cannot update ledger entries'
);
select throws_ok(
  $$ delete from ledger_entries where provider_event_id = 'verified-hold' $$,
  '42501', null, 'system cannot delete ledger entries'
);
select isnt_empty(
  $$ update applications set status = 'hired' where id = md5('open-job-application')::uuid returning id $$,
  'system can record a hire'
);

select * from finish();
rollback;

begin;
select plan(50);
\ir core_access_fixture.sql

with settlement_jobs as (
  insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
  select md5(scenario)::uuid, md5('client')::uuid, md5('category')::uuid, scenario, 'Fixture', now(),
         'SRID=4326;POINT(18.42 -33.92)', 'Fixture',
         case when scenario = 'no-fee' then 1 else 10000 end, 'open'
  from unnest(array['no-ledger', 'unpaid-with-hold', 'unpaid', 'complete', 'refund', 'split', 'cancel',
                    'wrong-split', 'dispute-split', 'no-fee']) scenario
  returning id, title, client_id, price_cents, currency, starts_at
), settlement_applications as (
  insert into applications (id, job_id, worker_id, offering_id)
  select md5(title || '-application')::uuid, id, md5('worker')::uuid, md5('worker-offering')::uuid
  from settlement_jobs
  returning id, job_id, worker_id
)
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
select md5(j.title || '-booking')::uuid, j.id, a.id, j.client_id, a.worker_id, j.price_cents,
       case when j.title = 'no-fee' then 0 else 1500 end, j.currency, j.starts_at
from settlement_jobs j join settlement_applications a on a.job_id = j.id;

set local role jeeker_system;
set local app.user_id = '';
set local app.system = 'off';

select throws_ok(
  format('update bookings set status = %L where id = md5(''no-ledger-booking'')::uuid', target),
  '23514', 'booking settlement requires a funded, marked-done or disputed booking',
  'system cannot mark an awaiting-payment booking ' || target
)
from unnest(array['completed', 'refunded']) target;

select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'hold', 11500, 'ZAR', 'funded-extra-hold') $$,
  '23514', 'ledger holds require an awaiting-payment booking', 'system cannot append a hold to a funded booking'
);

insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
select md5(scenario || '-booking')::uuid, 'hold', 11500, 'ZAR', 'settlement-' || scenario
from unnest(array['unpaid-with-hold', 'complete', 'refund', 'split', 'cancel', 'wrong-split', 'dispute-split']) scenario;

select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('unpaid-with-hold-booking')::uuid, 'hold', 11500, 'ZAR', 'balance-other-hold') $$,
  '23505', null, 'system cannot append a second hold to an awaiting-payment booking'
);

update bookings set status = 'funded', funded_at = now()
where id in (md5('complete-booking')::uuid, md5('refund-booking')::uuid,
             md5('split-booking')::uuid, md5('cancel-booking')::uuid,
             md5('wrong-split-booking')::uuid, md5('dispute-split-booking')::uuid);

insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('no-fee-booking')::uuid, 'hold', 1, 'ZAR', 'no-fee-hold');
update bookings set status = 'funded', funded_at = now() where id = md5('no-fee-booking')::uuid;
update bookings set status = 'marked_done' where id = md5('no-fee-booking')::uuid;
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('no-fee-booking')::uuid, 'release', 1, 'ZAR', 'no-fee-release');
select lives_ok(
  $$ update bookings set status = 'completed' where id = md5('no-fee-booking')::uuid $$,
  'system can complete a marked-done booking with a zero fee and a full release'
);

select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('disputed-job-booking')::uuid $$,
  '23514', 'booking settlement requires ledger outflows equal to the hold',
  'system cannot complete a disputed booking without ledger rows'
);

select throws_ok(
  $$ update bookings set status = 'cancelled' where id = md5('unpaid-with-hold-booking')::uuid $$,
  '23514', 'cancelling an unpaid booking requires an empty ledger',
  'system cannot cancel an unpaid booking with a hold'
);
select isnt_empty(
  $$ update bookings set status = 'cancelled' where id = md5('unpaid-booking')::uuid returning id $$,
  'system can cancel an unpaid booking with no ledger rows'
);

savepoint invalid_ledger_entries;
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('unpaid-booking')::uuid, 'hold', 11500, 'ZAR', 'cancelled-extra-hold') $$,
  '23514', 'ledger holds require an awaiting-payment booking', 'system cannot append a hold to a cancelled booking'
);
select throws_ok(
  format('insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
          values (md5(''unpaid-with-hold-booking'')::uuid, %L, 1, ''ZAR'', %L)', entry_type, entry_type),
  '23514', 'ledger outflows require a funded, marked-done or disputed booking',
  'system cannot append a ' || entry_type || ' to an awaiting-payment booking even with a hold'
)
from unnest(array['release', 'fee', 'refund']) entry_type;
select throws_ok(
  format('insert into ledger_entries (booking_id, type, amount_cents, currency)
          values (md5(''complete-booking'')::uuid, %L, 1, ''ZAR'')', entry_type),
  '23514', 'ledger outflows require a provider event id', 'system cannot append a ' || entry_type || ' without a provider event id'
)
from unnest(array['release', 'fee', 'refund']) entry_type;

rollback to savepoint invalid_ledger_entries;

insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('complete-booking')::uuid, 'release', 10000, 'ZAR', 'complete-release'),
       (md5('complete-booking')::uuid, 'fee', 1500, 'ZAR', 'complete-fee'),
       (md5('split-booking')::uuid, 'release', 9000, 'ZAR', 'split-release'),
       (md5('split-booking')::uuid, 'fee', 1500, 'ZAR', 'split-fee'),
       (md5('wrong-split-booking')::uuid, 'release', 9999, 'ZAR', 'wrong-split-release'),
       (md5('wrong-split-booking')::uuid, 'fee', 1501, 'ZAR', 'wrong-split-fee'),
       (md5('cancel-job-booking')::uuid, 'refund', 1000, 'ZAR', 'cancel-job-partial-refund');

savepoint wrong_split;
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('wrong-split-booking')::uuid $$,
  '23514', 'completing without a refund requires the booking price and fee split',
  'system cannot complete with the wrong release and fee even when the ledger balances'
);

rollback to savepoint wrong_split;

update bookings set status = 'disputed' where id = md5('dispute-split-booking')::uuid;
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('dispute-split-booking')::uuid, 'release', 9000, 'ZAR', 'dispute-release'),
       (md5('dispute-split-booking')::uuid, 'fee', 1500, 'ZAR', 'dispute-fee'),
       (md5('dispute-split-booking')::uuid, 'refund', 1000, 'ZAR', 'dispute-refund');
select isnt_empty(
  $$ update bookings set status = 'completed' where id = md5('dispute-split-booking')::uuid returning id $$,
  'system can complete a disputed booking with a balanced partial refund'
);

select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('split-booking')::uuid $$,
  '23514', null, 'system cannot complete when the release leaves the ledger short'
);
select throws_ok(
  $$ update bookings set status = 'refunded' where id = md5('complete-booking')::uuid $$,
  '23514', null, 'system cannot mark a balanced booking refunded without a refund'
);
select isnt_empty(
  $$ update bookings set status = 'completed' where id = md5('complete-booking')::uuid returning id $$,
  'system can complete with a full release and fee'
);
select throws_ok(
  $$ update bookings set status = 'cancelled' where id = md5('split-booking')::uuid $$,
  '23514', 'booking settlement requires ledger outflows equal to the hold',
  'system cannot cancel funded while the ledger is short'
);
update bookings set status = 'marked_done' where id = md5('cancel-job-booking')::uuid;
select throws_ok(
  $$ update bookings set status = 'cancelled' where id = md5('cancel-job-booking')::uuid $$,
  '23514', 'booking settlement requires ledger outflows equal to the hold',
  'system cannot cancel marked done while the ledger is short'
);
update bookings set status = 'disputed' where id = md5('cancel-job-booking')::uuid;
select throws_ok(
  $$ update bookings set status = 'cancelled' where id = md5('cancel-job-booking')::uuid $$,
  '23514', 'booking settlement requires ledger outflows equal to the hold',
  'system cannot cancel disputed while the ledger is short'
);
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('split-booking')::uuid, 'refund', 1000, 'ZAR', 'split-refund'),
       (md5('refund-booking')::uuid, 'refund', 11500, 'ZAR', 'full-refund'),
       (md5('cancel-booking')::uuid, 'refund', 11500, 'ZAR', 'cancel-refund');

select isnt_empty(
  $$ update bookings set status = 'cancelled' where id = md5('split-booking')::uuid returning id $$,
  'system can cancel funded with a split refund, release and fee'
);
select isnt_empty(
  $$ update bookings set status = 'cancelled' where id = md5('cancel-booking')::uuid returning id $$,
  'system can cancel funded with a full refund'
);
select isnt_empty(
  $$ update bookings set status = 'refunded' where id = md5('refund-booking')::uuid returning id $$,
  'system can mark refunded with a full refund'
);
select isnt_empty(
  $$ update bookings set status = status where id = md5('refunded-job-booking')::uuid returning id $$,
  'system can leave a preexisting terminal booking unchanged'
);

select throws_ok(
  format($test$do $$
    begin
      update bookings set status = %L where id = md5(%L)::uuid;
      raise exception 'terminal update unexpectedly succeeded';
    end
  $$$test$, target, booking),
  '23514', 'terminal booking status cannot change', 'system cannot change ' || original || ' to ' || target
)
from (values ('completed', 'complete-booking'), ('refunded', 'refund-booking'), ('cancelled', 'unpaid-booking'))
  as terminal(original, booking)
cross join unnest(enum_range(null::booking_status)) target
where target::text <> original;

select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('complete-booking')::uuid, 'refund', 1, 'ZAR', 'completed-extra-refund') $$,
  '23514', 'ledger outflows require a funded, marked-done or disputed booking',
  'system cannot append an outflow to a completed booking'
);

set local role jeeker_migrator;
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('disputed-job-booking')::uuid $$,
  '23514', 'booking settlement requires ledger outflows equal to the hold', 'the table owner must also settle before completing'
);
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('cancel-job-booking')::uuid, 'refund', 10500, 'ZAR', 'cancel-job-rest-refund');
select isnt_empty(
  $$ update bookings set status = 'completed' where id = md5('cancel-job-booking')::uuid returning id $$,
  'a disputed booking with refund rows needs only balanced outflows to complete'
);

select is(
  has_function_privilege('jeeker_app', 'public.require_booking_settlement()', 'EXECUTE'),
  false, 'the settlement trigger function has no public execute grant'
);
select is(
  has_function_privilege('jeeker_app', 'public.guard_ledger_insert()', 'EXECUTE'),
  false, 'the ledger insert trigger function has no public execute grant'
);

select * from finish();
rollback;

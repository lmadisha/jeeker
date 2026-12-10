begin;
select plan(39);
\ir core_access_fixture.sql

with jobs_to_release as (
  insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
  select md5(scenario)::uuid, md5('client')::uuid, md5('category')::uuid, scenario, 'Fixture', now(),
         'SRID=4326;POINT(18.42 -33.92)', 'Fixture',
         case when scenario = 'zero-fee' then 1 else 10000 end, 'open'
  from unnest(array['manual-release', 'due-release', 'future-release', 'zero-fee', 'unpaid-release', 'cancelled-release', 'poison-release']) scenario
  returning id, title, client_id, price_cents, currency, starts_at
), applications_to_release as (
  insert into applications (id, job_id, worker_id, offering_id)
  select md5(title || '-application')::uuid, id, md5('worker')::uuid, md5('worker-offering')::uuid
  from jobs_to_release
  returning id, job_id, worker_id
)
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
select md5(j.title || '-booking')::uuid, j.id, a.id, j.client_id, a.worker_id, j.price_cents,
       case when j.title = 'zero-fee' then 0 else 1500 end, j.currency, j.starts_at
from jobs_to_release j join applications_to_release a on a.job_id = j.id;

insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
select id, 'hold', price_cents + fee_cents, currency, 'release-test-hold:' || id
from bookings
where id in (select md5(x || '-booking')::uuid from unnest(array['manual-release', 'due-release', 'future-release', 'zero-fee', 'poison-release']) x);

update bookings set status = 'cancelled' where id = md5('cancelled-release-booking')::uuid;
update bookings set status = 'funded', funded_at = now()
where id in (select md5(x || '-booking')::uuid from unnest(array['manual-release', 'due-release', 'future-release', 'zero-fee', 'poison-release']) x);
update bookings set status = 'marked_done', marked_done_at = now() - interval '2 days',
  auto_release_at = now() + case when id = md5('poison-release-booking')::uuid then interval '-2 minutes'
                                 when id = md5('due-release-booking')::uuid then interval '-1 minute'
                                 else interval '1 hour' end
where id in (select md5(x || '-booking')::uuid from unnest(array['manual-release', 'due-release', 'future-release', 'zero-fee', 'poison-release']) x);

-- A prior outflow makes settlement exceed the original hold at the fee entry.
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('poison-release-booking')::uuid, 'refund', 1, 'ZAR', 'release-test-poison-refund');
select throws_ok(
  $$select public.release_booking(md5('poison-release-booking')::uuid)$$,
  '23514', 'ledger outflows cannot exceed the booking hold', 'the first due booking cannot settle'
);

set local role jeeker_system;
select is(public.release_booking(md5('manual-release-booking')::uuid), 'released', 'system settles a marked-done booking');
select is((select status::text from bookings where id = md5('manual-release-booking')::uuid), 'completed', 'booking completes');
select results_eq(
  $$select type::text, amount_cents, provider_event_id from ledger_entries
    where booking_id = md5('manual-release-booking')::uuid and type <> 'hold' order by type::text$$,
  $$values ('fee', 1500::bigint, 'fee:' || md5('manual-release-booking')::uuid),
           ('release', 10000::bigint, 'release:' || md5('manual-release-booking')::uuid)$$,
  'ledger outflows equal the 11500 cent hold and use fixed keys'
);
select is(public.release_booking(md5('manual-release-booking')::uuid), 'already_completed', 'repeat release is harmless');
select is((select count(*) from ledger_entries where booking_id = md5('manual-release-booking')::uuid), 3::bigint, 'replay appends no entries');
select results_eq(
  $$select amount_cents, status, idempotency_key from payouts where booking_id = md5('manual-release-booking')::uuid$$,
  $$values (10000::bigint, 'pending', 'payout:' || md5('manual-release-booking')::uuid)$$, 'one pending payout for the full worker price'
);
select is(public.release_booking(md5(scenario || '-booking')::uuid), 'invalid_state', scenario || ' cannot be released')
from unnest(array['funded-job', 'disputed-job', 'cancelled-release', 'unpaid-release']) scenario;
select is(public.release_booking(md5('zero-fee-booking')::uuid), 'released', 'zero-fee booking can settle without a zero-value entry');
select throws_ok(
  $$update payouts set amount_cents = 1$$, '42501', null, 'system cannot modify payout amounts'
);

update payouts set attempts = 1, last_error = 'payout_provider_error',
  next_attempt_at = now() + interval '1 minute'
where booking_id = md5('manual-release-booking')::uuid;
select results_eq(
  $$select status, attempts, next_attempt_at from payouts where booking_id = md5('manual-release-booking')::uuid$$,
  $$select 'pending'::text, 1, now() + interval '1 minute'$$, 'system can reschedule a pending payout'
);
update payouts set status = 'sent', provider_operation_id = 'test-operation', last_error = null
where booking_id = md5('manual-release-booking')::uuid;
select is((select status from payouts where booking_id = md5('manual-release-booking')::uuid),
  'sent', 'system can send a pending payout');
update payouts set status = 'failed', last_error = 'payout_provider_error'
where booking_id = md5('zero-fee-booking')::uuid;
select is((select status from payouts where booking_id = md5('zero-fee-booking')::uuid),
  'failed', 'system can fail a pending payout');
update payouts set attempts = 999
where booking_id in (md5('manual-release-booking')::uuid, md5('zero-fee-booking')::uuid);
select is((select attempts from payouts where booking_id = md5('manual-release-booking')::uuid),
  1, 'system cannot update a sent payout');
select is((select attempts from payouts where booking_id = md5('zero-fee-booking')::uuid),
  0, 'system cannot update a failed payout');
select throws_ok(
  $$update payouts set idempotency_key = 'other'$$, '42501', null, 'system cannot modify payout idempotency keys'
);
select throws_ok('select public.release_due_bookings()', '42501', null, 'system cannot execute the due sweep');
reset role;

set local role jeeker_readonly;
select throws_ok('select * from payouts', '42501', null, 'readonly cannot read payout rows');
reset role;

-- FR-16 (#102): an overdue disputed or cancelled booking is never released by the sweep.
update bookings set auto_release_at = now() - interval '5 minutes'
where id in (md5('disputed-job-booking')::uuid, md5('cancelled-release-booking')::uuid);

select ok((select prosecdef from pg_proc where oid = 'public.release_due_bookings()'::regprocedure),
  'the due sweep runs with its owner privileges');
select 'set local role jeeker_migrator' where exists (select from pg_roles where rolname = 'jeeker_migrator')
\gexec
select lives_ok('select public.release_due_bookings()', 'the due sweep skips a failed settlement when run as the scheduler');
reset role;
select is((select status::text from bookings where id = md5('poison-release-booking')::uuid),
  'marked_done', 'the failed settlement rolls back');
select is((select status::text from bookings where id = md5('due-release-booking')::uuid), 'completed', 'expired booking releases');
select is((select status::text from bookings where id = md5('future-release-booking')::uuid), 'marked_done', 'future booking is untouched');
select is((select status::text from bookings where id = md5('disputed-job-booking')::uuid),
  'disputed', 'an overdue disputed booking is not released');
select is((select status::text from bookings where id = md5('cancelled-release-booking')::uuid),
  'cancelled', 'an overdue cancelled booking is not released');
select is((select count(*) from ledger_entries
  where booking_id in (md5('disputed-job-booking')::uuid, md5('cancelled-release-booking')::uuid)
    and type in ('release', 'fee')), 0::bigint, 'the sweep writes no release or fee for them');
select is((select count(*) from payouts
  where booking_id in (md5('disputed-job-booking')::uuid, md5('cancelled-release-booking')::uuid)),
  0::bigint, 'the sweep queues no payout for them');

set local role jeeker_app;
select throws_ok(
  $$select public.release_booking(md5('future-release-booking')::uuid)$$, '42501', null, 'app cannot settle directly'
);
select throws_ok('select * from payouts', '42501', null, 'app cannot read payout rows');
select throws_ok('select public.release_due_bookings()', '42501', null, 'app cannot execute the due sweep');
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is(public.booking_payout_status(md5('manual-release-booking')::uuid), 'sent', 'the active worker sees their payout');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is(public.booking_payout_status(md5('manual-release-booking')::uuid), null, 'the client cannot see payout status');
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is(public.booking_payout_status(md5('manual-release-booking')::uuid), null, 'a stranger cannot see payout status');
reset role;
update users set suspended_at = now() where id = md5('worker')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is(public.booking_payout_status(md5('manual-release-booking')::uuid), null, 'an inactive worker cannot see their payout');
reset role;

select * from skip('pg_cron is absent', 2) where to_regclass('cron.job') is null;
select format($test$
  select is((select schedule from cron.job where jobname = 'jeeker-auto-release' and active),
    '* * * * *', 'release cron is registered every minute');
  select is((select schedule from cron.job where jobname = 'jeeker-cron-cleanup' and active),
    '0 3 * * *', 'cleanup cron is registered at 03:00 UTC');
$test$) where to_regclass('cron.job') is not null
\gexec
select * from finish();
rollback;

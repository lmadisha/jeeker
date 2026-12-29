begin;
select plan(41);
\ir core_access_fixture.sql

-- What the API tests saved for good is not part of this test.
update booking_refunds set status = 'pending' where status = 'failed';
update payouts set status = 'pending' where status = 'failed';
update unmatched_charges set status = 'pending' where status = 'failed';

-- One failed payment of each kind, two of them unmatched: one with a booking, one without. Oldest first by updated_at.
insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by, status, attempts, last_error, updated_at, next_attempt_at)
values (md5('cancel-job-booking')::uuid, 9000, 'ZAR', 'refund:' || md5('cancel-job-booking')::uuid, md5('client')::uuid,
        'failed', 8, 'refund_provider_error', '2026-12-01T08:00:00Z', 'infinity');
insert into payouts (booking_id, amount_cents, currency, idempotency_key, status, attempts, last_error, updated_at, next_attempt_at)
values (md5('cancel-job-booking')::uuid, 2000, 'ZAR', 'payout:' || md5('cancel-job-booking')::uuid,
        'failed', 8, 'payout_provider_error', '2026-12-02T08:00:00Z', 'infinity');
insert into unmatched_charges (id, provider_event_id, reference, booking_id, amount_cents, currency, reason, status, attempts, last_error, updated_at, next_attempt_at)
values (md5('known-charge')::uuid, 'late-known', md5('cancel-job-booking')::uuid::text, md5('cancel-job-booking')::uuid, 11500, 'ZAR',
        'duplicate_charge', 'failed', 8, 'refund_provider_error', '2026-12-03T08:00:00Z', 'infinity'),
       (md5('unknown-charge')::uuid, 'late-unknown', 'nobody knows this', null, 500, 'ZAR',
        'unknown_booking', 'failed', 8, 'refund_provider_error', '2026-12-04T08:00:00Z', 'infinity');
-- Not failed: never listed, never sent again.
insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by, status, provider_operation_id)
values (md5('refunded-job-booking')::uuid, 1000, 'ZAR', 'refund:' || md5('refunded-job-booking')::uuid, md5('client')::uuid, 'sent', 'op-1');
insert into payouts (booking_id, amount_cents, currency, idempotency_key)
values (md5('refunded-job-booking')::uuid, 1000, 'ZAR', 'payout:' || md5('refunded-job-booking')::uuid);
insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason)
values ('late-waiting', 'nobody knows this', 700, 'ZAR', 'unknown_booking');

-- 1. No role but a signed-in app user.
set local role jeeker_system;
set local app.user_id = '';
select throws_ok('select * from read_failed_payments()', '42501', null, 'the system role cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'the system role cannot send again');
reset role;
set local role jeeker_readonly;
select throws_ok('select * from read_failed_payments()', '42501', null, 'readonly cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'readonly cannot send again');
reset role;
set local role jeeker_app;
select throws_ok('select * from read_failed_payments()', '42501', null, 'the app role without a person cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'the app role without a person cannot send again');

-- 2. Signed-in people who may not.
select pg_temp.act_as(md5('client')::uuid::text);
select throws_ok('select * from read_failed_payments()', '42501', null, 'a client cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'a client cannot send again');
select pg_temp.act_as(md5('worker')::uuid::text);
select throws_ok('select * from read_failed_payments()', '42501', null, 'a worker cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'a worker cannot send again');
select pg_temp.act_as(md5('support')::uuid::text);
select throws_ok('select * from read_failed_payments()', '42501', null, 'support cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'support cannot send again');
select pg_temp.act_as(md5('moderator')::uuid::text);
select throws_ok('select * from read_failed_payments()', '42501', null, 'a moderator cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'a moderator cannot send again');
reset role;
update users set suspended_at = now() where id = md5('finance')::uuid;
set local role jeeker_app;
select pg_temp.act_as(md5('finance')::uuid::text);
select throws_ok('select * from read_failed_payments()', '42501', null, 'suspended finance cannot read the list');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'suspended finance cannot send again');
reset role;
update users set suspended_at = null where id = md5('finance')::uuid;

-- 3. The list.
create temp table expected as
select * from (values
  ('refund', md5('cancel-job-booking')::uuid, md5('cancel-job-booking')::uuid, md5('cancel-job-booking')::uuid::text, null::text,
   'cancel-job', 9000::bigint, 'ZAR', null::text, 8, 'refund_provider_error', '2026-12-01T08:00:00Z'::timestamptz),
  ('payout', md5('cancel-job-booking')::uuid, md5('cancel-job-booking')::uuid, md5('cancel-job-booking')::uuid::text, null,
   'cancel-job', 2000, 'ZAR', null, 8, 'payout_provider_error', '2026-12-02T08:00:00Z'),
  ('unmatched_charge', md5('known-charge')::uuid, md5('cancel-job-booking')::uuid, md5('cancel-job-booking')::uuid::text, 'late-known',
   'cancel-job', 11500, 'ZAR', 'duplicate_charge', 8, 'refund_provider_error', '2026-12-03T08:00:00Z'),
  ('unmatched_charge', md5('unknown-charge')::uuid, null, 'nobody knows this', 'late-unknown',
   null, 500, 'ZAR', 'unknown_booking', 8, 'refund_provider_error', '2026-12-04T08:00:00Z')
) as e(kind, id, booking_id, reference, provider_event_id, job_title, amount_cents, currency, reason, attempts, last_error, failed_at);
grant select on expected to jeeker_app;
set local role jeeker_app;
select pg_temp.act_as(md5('finance')::uuid::text);
select results_eq('select * from read_failed_payments()', 'select * from expected', 'finance sees the four failures, oldest first');
select pg_temp.act_as(md5('super_admin')::uuid::text);
select results_eq('select * from read_failed_payments()', 'select * from expected', 'a super admin sees the same');

-- 4. Staff who are a party to the booking.
reset role;
savepoint parties;
update users set is_client = false, admin_level = 'finance' where id = md5('client')::uuid;
update users set is_worker = false, admin_level = 'finance' where id = md5('worker')::uuid;
set local role jeeker_app;
select pg_temp.act_as(md5('client')::uuid::text);
select results_eq('select id from read_failed_payments()', $$ values (md5('unknown-charge')::uuid) $$, 'the client of the booking sees only the other payment');
select throws_ok($$ select retry_failed_payment('refund', md5('cancel-job-booking')::uuid) $$, '42501', null, 'the client cannot send their refund again');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'the client cannot send the payout again');
select throws_ok($$ select retry_failed_payment('unmatched_charge', md5('known-charge')::uuid) $$, '42501', null, 'the client cannot return their payment');
select pg_temp.act_as(md5('worker')::uuid::text);
select results_eq('select id from read_failed_payments()', $$ values (md5('unknown-charge')::uuid) $$, 'the worker of the booking sees only the other payment');
select throws_ok($$ select retry_failed_payment('refund', md5('cancel-job-booking')::uuid) $$, '42501', null, 'the worker cannot send the refund again');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, '42501', null, 'the worker cannot send their payout again');
select throws_ok($$ select retry_failed_payment('unmatched_charge', md5('known-charge')::uuid) $$, '42501', null, 'the worker cannot return that payment');
reset role;
rollback to savepoint parties;

-- 7. The system role cannot reopen a failed row.
set local role jeeker_system;
set local app.user_id = '';
select is_empty($$ update booking_refunds set status = 'pending', last_error = null where status = 'failed' returning booking_id $$, 'system cannot reopen a refund');
select is_empty($$ update payouts set status = 'pending', last_error = null where status = 'failed' returning booking_id $$, 'system cannot reopen a payout');
select is_empty($$ update unmatched_charges set status = 'pending', last_error = null where status = 'failed' returning id $$, 'system cannot reopen an unmatched charge');
reset role;

-- 5. Send again.
set local role jeeker_app;
select pg_temp.act_as(md5('finance')::uuid::text);
select lives_ok($$ select retry_failed_payment('refund', md5('cancel-job-booking')::uuid) $$, 'finance sends the refund again');
select lives_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, 'finance sends the payout again');
select pg_temp.act_as(md5('super_admin')::uuid::text);
select lives_ok($$ select retry_failed_payment('unmatched_charge', md5('unknown-charge')::uuid) $$, 'a super admin returns the payment again');

-- 6. Refused tries.
select throws_ok($$ select retry_failed_payment('refund', md5('cancel-job-booking')::uuid) $$, 'JK005', null, 'a refund cannot be sent again twice');
select throws_ok($$ select retry_failed_payment('payout', md5('cancel-job-booking')::uuid) $$, 'JK005', null, 'a payout cannot be sent again twice');
select throws_ok($$ select retry_failed_payment('unmatched_charge', md5('unknown-charge')::uuid) $$, 'JK005', null, 'a return cannot be sent again twice');
select throws_ok($$ select retry_failed_payment('refund', md5('refunded-job-booking')::uuid) $$, 'JK005', null, 'a sent payment is not sent again');
select throws_ok($$ select retry_failed_payment('refund', md5('nobody')::uuid) $$, 'P0002', null, 'an unknown refund is not found');
select throws_ok($$ select retry_failed_payment('payout', md5('nobody')::uuid) $$, 'P0002', null, 'an unknown payout is not found');
select throws_ok($$ select retry_failed_payment('unmatched_charge', md5('nobody')::uuid) $$, 'P0002', null, 'an unknown charge is not found');
reset role;

select results_eq(
  $$ select kind, status, attempts, next_attempt_at <= now(), last_error, idempotency_key, amount_cents, currency::text from (
       select 1 as n, 'refund' as kind, status, attempts, next_attempt_at, last_error, idempotency_key, amount_cents, currency
         from booking_refunds where booking_id = md5('cancel-job-booking')::uuid
       union all select 2, 'payout', status, attempts, next_attempt_at, last_error, idempotency_key, amount_cents, currency
         from payouts where booking_id = md5('cancel-job-booking')::uuid
       union all select 3, 'unmatched_charge', status, attempts, next_attempt_at, last_error, idempotency_key, amount_cents, currency
         from unmatched_charges where id = md5('unknown-charge')::uuid
     ) q order by n $$,
  $$ values
     ('refund', 'pending', 0, true, null::text, 'refund:' || md5('cancel-job-booking')::uuid, 9000::bigint, 'ZAR'),
     ('payout', 'pending', 0, true, null, 'payout:' || md5('cancel-job-booking')::uuid, 2000, 'ZAR'),
     ('unmatched_charge', 'pending', 0, true, null, 'refund-unmatched:late-unknown', 500, 'ZAR') $$,
  'pending again, due now, with the same key and amount');
select results_eq(
  $$ select actor_id, action, target_type, target_id, details from audit_log
     where action like '%.retry' and target_id in (md5('cancel-job-booking')::uuid, md5('unknown-charge')::uuid) order by action $$,
  $$ values
     (md5('finance')::uuid, 'payout.retry', 'payout', md5('cancel-job-booking')::uuid,
      '{"from":"failed","to":"pending","amountCents":2000,"currency":"ZAR"}'::jsonb),
     (md5('finance')::uuid, 'refund.retry', 'refund', md5('cancel-job-booking')::uuid,
      '{"from":"failed","to":"pending","amountCents":9000,"currency":"ZAR"}'::jsonb),
     (md5('super_admin')::uuid, 'unmatched_charge.retry', 'unmatched_charge', md5('unknown-charge')::uuid,
      '{"from":"failed","to":"pending","amountCents":500,"currency":"ZAR"}'::jsonb) $$,
  'one audit entry for each, none for a refused try');

select * from finish();
rollback;

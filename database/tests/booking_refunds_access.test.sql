begin;
select plan(36);
\ir core_access_fixture.sql

-- funded-job-booking: funded, 11500 hold (10000 price + 1500 fee), job filled.
-- A 25% share kept: worker 2500, fee 375, refund 8625.

-- Table checks, as the owner (policies do not apply).
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('disputed-job-booking')::uuid, 0, 'ZAR', 'refund:' || md5('disputed-job-booking')::uuid, md5('client')::uuid) $$,
  '23514', null, 'a refund must be a positive amount'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('disputed-job-booking')::uuid, 1, 'ZAR', 'refund:other', md5('client')::uuid) $$,
  '23514', null, 'the idempotency key must be derived from the booking'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by, status)
     values (md5('disputed-job-booking')::uuid, 1, 'ZAR', 'refund:' || md5('disputed-job-booking')::uuid, md5('client')::uuid, 'sent') $$,
  '23514', null, 'a sent refund needs the provider operation id'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by, status)
     values (md5('disputed-job-booking')::uuid, 1, 'ZAR', 'refund:' || md5('disputed-job-booking')::uuid, md5('client')::uuid, 'failed') $$,
  '23514', null, 'a failed refund needs an error'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('disputed-job-booking')::uuid, 1, 'ZAR', 'refund:' || md5('disputed-job-booking')::uuid, md5('nobody')::uuid) $$,
  '23503', null, 'the requester must be a user'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values (md5('client')::uuid, 'cancellation', '/jobs/' || md5('open-job')::uuid || '/applicants') $$,
  '23514', null, 'a cancellation notification must open a booking'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path) values (md5('client')::uuid, 'cancellation', '/bookings/' || md5('funded-job-booking')::uuid) $$,
  'a cancellation notification can open a booking'
);

set local role jeeker_system;
set local app.user_id = '';

-- The refund can be queued only once the ledger and the booking record it.
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('funded-job-booking')::uuid, 8625, 'ZAR', 'refund:' || md5('funded-job-booking')::uuid, md5('client')::uuid) $$,
  '42501', null, 'system cannot queue a refund for a booking that is not refunded'
);
select throws_ok(
  $$ insert into payouts (booking_id, amount_cents, currency, idempotency_key)
     values (md5('funded-job-booking')::uuid, 2500, 'ZAR', 'payout:' || md5('funded-job-booking')::uuid) $$,
  '42501', null, 'system cannot queue a payout for a booking that is not settled'
);

insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('funded-job-booking')::uuid, 'refund', 8625, 'ZAR', 'refund:' || md5('funded-job-booking')::uuid),
       (md5('funded-job-booking')::uuid, 'release', 2500, 'ZAR', 'release:' || md5('funded-job-booking')::uuid),
       (md5('funded-job-booking')::uuid, 'fee', 375, 'ZAR', 'fee:' || md5('funded-job-booking')::uuid);
select lives_ok(
  $$ update bookings set status = 'refunded' where id = md5('funded-job-booking')::uuid $$,
  'system can refund a funded booking once the outflows equal the hold'
);

select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('funded-job-booking')::uuid, 8624, 'ZAR', 'refund:' || md5('funded-job-booking')::uuid, md5('client')::uuid) $$,
  '42501', null, 'system cannot queue a refund that differs from the ledger refund'
);
select throws_ok(
  $$ insert into payouts (booking_id, amount_cents, currency, idempotency_key)
     values (md5('funded-job-booking')::uuid, 2501, 'ZAR', 'payout:' || md5('funded-job-booking')::uuid) $$,
  '42501', null, 'system cannot queue a payout that differs from the ledger release'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('funded-job-booking')::uuid, 8625, 'USD', 'refund:' || md5('funded-job-booking')::uuid, md5('client')::uuid) $$,
  '42501', null, 'system cannot queue a refund in another currency than the booking'
);
select throws_ok(
  $$ insert into payouts (booking_id, amount_cents, currency, idempotency_key)
     values (md5('funded-job-booking')::uuid, 2500, 'USD', 'payout:' || md5('funded-job-booking')::uuid) $$,
  '42501', null, 'system cannot queue a payout in another currency than the booking'
);
select lives_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('funded-job-booking')::uuid, 8625, 'ZAR', 'refund:' || md5('funded-job-booking')::uuid, md5('client')::uuid) $$,
  'system queues the refund the ledger records'
);
select lives_ok(
  $$ insert into payouts (booking_id, amount_cents, currency, idempotency_key)
     values (md5('funded-job-booking')::uuid, 2500, 'ZAR', 'payout:' || md5('funded-job-booking')::uuid) $$,
  'system queues the worker share the ledger records'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('funded-job-booking')::uuid, 8625, 'ZAR', 'refund:' || md5('funded-job-booking')::uuid, md5('client')::uuid) $$,
  '23505', null, 'a booking has one refund'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by, status)
     values (md5('refunded-job-booking')::uuid, 1, 'ZAR', 'refund:' || md5('refunded-job-booking')::uuid, md5('client')::uuid, 'sent') $$,
  '42501', null, 'system cannot insert a refund that is already sent'
);
select results_eq(
  $$ select amount_cents, status from booking_refunds
     where booking_id = md5('funded-job-booking')::uuid $$,
  $$ values (8625::bigint, 'pending'::text) $$,
  'system sees the queued refund'
);
select throws_ok(
  $$ update booking_refunds set amount_cents = 1 $$, '42501', null, 'system cannot modify the refund amount'
);
select results_eq(
  $$ update booking_refunds
     set status = 'sent', attempts = attempts + 1, provider_operation_id = 'refund-1', updated_at = now()
     where booking_id = md5('funded-job-booking')::uuid returning status, attempts $$,
  $$ values ('sent'::text, 1) $$,
  'system records the provider result on the pending refund'
);
select is_empty(
  $$ update booking_refunds set status = 'pending', provider_operation_id = null
     where booking_id = md5('funded-job-booking')::uuid returning booking_id $$,
  'a sent refund cannot be reopened'
);

-- The job: a booking with no live booking left releases its job. A live booking blocks it.
select is_empty(
  $$ update jobs set status = 'cancelled' where id = md5('disputed-job')::uuid returning id $$,
  'system cannot release a job that still has a live booking'
);
select throws_ok(
  $$ update jobs set status = 'cancelled' where id = md5('open-job')::uuid $$,
  '42501', null, 'system cannot cancel an open job'
);
select results_eq(
  $$ update jobs set status = 'open' where id = md5('funded-job')::uuid returning status $$,
  $$ values ('open'::job_status) $$,
  'system reopens the job of a refunded booking'
);
select lives_ok(
  $$ update applications set status = 'withdrawn' where id = md5('funded-job-application')::uuid $$,
  'system withdraws the application of a cancelled booking'
);
select is(
  (select cancellations from offerings where id = md5('worker-offering')::uuid),
  0, 'system reads the worker cancellation count'
);
select results_eq(
  $$ update offerings set cancellations = cancellations + 1
     where id = md5('worker-offering')::uuid returning cancellations $$,
  $$ values (1) $$,
  'system counts the worker cancellation'
);
select throws_ok(
  $$ update offerings set rate_cents = 1 where id = md5('worker-offering')::uuid $$,
  '42501', null, 'system cannot change other offering columns'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path, params) values
     (md5('client')::uuid, 'cancellation', '/bookings/' || md5('funded-job-booking')::uuid, '{"job_title":"Funded job"}') $$,
  'system tells the other party'
);

-- A party reads only the safe columns of their own booking's refund.
reset role;
set local role jeeker_app;
select pg_temp.act_as(md5('client')::uuid::text);
select is((select count(*) from booking_refunds), 1::bigint, 'the client sees their refund');
select throws_ok(
  $$ select last_error from booking_refunds $$, '42501', null, 'a party cannot read the provider error'
);
select pg_temp.act_as(md5('worker')::uuid::text);
select is((select count(*) from booking_refunds), 1::bigint, 'the worker sees the refund of their booking');
select pg_temp.act_as(md5('stranger')::uuid::text);
select is((select count(*) from booking_refunds), 0::bigint, 'a stranger sees no refunds');
select throws_ok(
  $$ update booking_refunds set status = 'sent' $$, '42501', null, 'an app user cannot update a refund'
);
select throws_ok(
  $$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
     values (md5('disputed-job-booking')::uuid, 1, 'ZAR', 'refund:' || md5('disputed-job-booking')::uuid, md5('client')::uuid) $$,
  '42501', null, 'an app user cannot insert a refund'
);

select * from finish();
rollback;

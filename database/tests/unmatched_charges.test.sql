begin;
select no_plan();

select ok((select relrowsecurity from pg_class where oid = 'public.unmatched_charges'::regclass),
  'unmatched charges use row-level security');

set local role jeeker_system;
insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason, idempotency_key)
values ('test-refunded', 'unknown-reference', 1250, 'ZAR', 'unknown_booking', 'refund-unmatched:test-refunded'),
       ('test-failed', 'other-reference', 1500, 'ZAR', 'unknown_booking', 'refund-unmatched:test-failed');
insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason, idempotency_key)
values ('test-refunded', 'unknown-reference', 1250, 'ZAR', 'unknown_booking', 'refund-unmatched:test-refunded')
on conflict (provider_event_id) do nothing;

select results_eq(
  $$select amount_cents, status, attempts from unmatched_charges where provider_event_id = 'test-refunded'$$,
  $$values (1250::bigint, 'pending'::text, 0)$$, 'system can insert and read one pending row after a replay');
select throws_ok($$insert into unmatched_charges
  (provider_event_id, reference, amount_cents, currency, reason, idempotency_key, status, last_error)
  values ('test-terminal', 'unknown-reference', 1, 'ZAR', 'unknown_booking', 'refund-unmatched:test-terminal',
          'failed', 'refund_provider_error')$$, '42501', null, 'system can only insert charges as pending');
select throws_ok($$update unmatched_charges set last_error = 'arbitrary error text'$$,
  '23514', null, 'only fixed error codes are stored');
select throws_ok('delete from unmatched_charges', '42501', null, 'system cannot delete charges');

select throws_ok(format('update unmatched_charges set %I = default', column_name), '42501', null,
  'system cannot update ' || column_name)
from unnest(array['provider_event_id', 'reference', 'booking_id', 'amount_cents', 'currency',
  'reason', 'idempotency_key', 'created_at']) as columns(column_name);

update unmatched_charges set attempts = 1, last_error = 'refund_provider_error',
  next_attempt_at = now() + interval '1 minute', updated_at = now() + interval '1 second'
where provider_event_id = 'test-refunded';
select results_eq(
  $$select attempts, last_error, next_attempt_at, updated_at from unmatched_charges
    where provider_event_id = 'test-refunded'$$,
  $$select 1, 'refund_provider_error'::text, now() + interval '1 minute', now() + interval '1 second'$$,
  'system can reschedule a pending refund');

update unmatched_charges set status = 'refunded', refund_operation_id = 'test-operation', last_error = null
where provider_event_id = 'test-refunded';
update unmatched_charges set status = 'failed', last_error = 'refund_provider_error'
where provider_event_id = 'test-failed';
update unmatched_charges set status = 'pending', attempts = 99, refund_operation_id = null
where provider_event_id in ('test-refunded', 'test-failed');
select results_eq(
  $$select status, attempts, refund_operation_id from unmatched_charges
    where provider_event_id in ('test-refunded', 'test-failed') order by provider_event_id$$,
  $$values ('failed'::text, 0, null::text), ('refunded'::text, 1, 'test-operation'::text)$$,
  'failed and refunded rows are terminal');
reset role;

set local role jeeker_app;
set local app.system = 'on';
select throws_ok('select * from unmatched_charges', '42501', null, 'app cannot read charges');
select throws_ok('insert into unmatched_charges default values', '42501', null, 'app cannot insert charges');
select throws_ok('update unmatched_charges set status = default', '42501', null, 'app cannot update charges');
select throws_ok('delete from unmatched_charges', '42501', null, 'app cannot delete charges');
reset role;

set local role jeeker_readonly;
select throws_ok('select * from unmatched_charges', '42501', null, 'readonly cannot read charges');
select throws_ok('insert into unmatched_charges default values', '42501', null, 'readonly cannot insert charges');
select throws_ok('update unmatched_charges set status = default', '42501', null, 'readonly cannot update charges');
select throws_ok('delete from unmatched_charges', '42501', null, 'readonly cannot delete charges');
reset role;

select * from finish();
rollback;

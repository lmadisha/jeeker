-- unmatched_charges: a verified payment that funded no booking, kept so that it is paid back (#218).
begin;
select plan(26);
\ir core_access_fixture.sql
update users set email = 'c@example.test' where id = md5('client')::uuid;
update users set email_verified_at = now() where id = md5('client')::uuid;

set local role jeeker_system;
set local app.user_id = '';
select lives_ok($$ insert into unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason)
  values ('late-1', md5('cancel-job-booking')::uuid::text, md5('cancel-job-booking')::uuid, 11500, 'ZAR', 'duplicate_charge') $$, 'system records a second charge');
select lives_ok($$ insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason)
  values ('late-2', 'nobody knows this', 500, 'ZAR', 'unknown_booking') $$, 'system records an unknown booking');
select lives_ok($$ insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason)
  values ('refund:' || md5('cancel-job-booking')::uuid, 'nobody knows this either', 700, 'ZAR', 'unknown_booking') $$, 'and another one, whose id looks like one of our own keys');
select throws_ok($$ insert into unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason)
  values ('fixture-hold-' || md5('funded-job-booking')::uuid, md5('cancel-job-booking')::uuid::text, md5('cancel-job-booking')::uuid, 11500, 'ZAR', 'not_payable') $$,
  '42501', null, 'the charge that funded a booking cannot be queued for paying back');
select throws_ok($$ insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason, status, provider_operation_id)
  values ('late-3', 'x', 500, 'ZAR', 'unknown_booking', 'sent', 'op') $$, '42501', null, 'system cannot insert a finished row');
select throws_ok($$ update unmatched_charges set amount_cents = 1 $$, '42501', null, 'system cannot change the amount');
select is((select idempotency_key from unmatched_charges where provider_event_id = 'late-1'), 'refund-unmatched:late-1', 'key comes from the event');
select lives_ok($$ update unmatched_charges set status = 'sent', attempts = 1, provider_operation_id = 'r1', updated_at = now() where provider_event_id = 'late-1' $$, 'system records the refund');
select lives_ok($$ update unmatched_charges set status = 'failed', attempts = 8, last_error = 'refund_provider_error', updated_at = now() where provider_event_id = 'late-2' $$, 'system records the failure');
select is_empty($$ update unmatched_charges set status = 'pending', last_error = null where provider_event_id = 'late-2' returning id $$, 'system cannot reopen a failed row');
update unmatched_charges set status = 'sent', attempts = 1, provider_operation_id = 'r3' where provider_event_id like 'refund:%';

-- the booking gets its own refund as well: two emails, not one
select lives_ok($$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
  values (md5('cancel-job-booking')::uuid, 'refund', 9000, 'ZAR', 'refund:' || md5('cancel-job-booking')::uuid),
    (md5('cancel-job-booking')::uuid, 'release', 2000, 'ZAR', 'release:' || md5('cancel-job-booking')::uuid),
    (md5('cancel-job-booking')::uuid, 'fee', 500, 'ZAR', 'fee:' || md5('cancel-job-booking')::uuid) $$, 'a kept charge with that id does not stop the refund of the booking');
select lives_ok($$ insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason)
  values ('fee:' || md5('cancel-job-booking')::uuid, 'nobody knows this', 700, 'ZAR', 'unknown_booking') $$, 'nor the other way round');
update bookings set status = 'refunded' where id = md5('cancel-job-booking')::uuid;
select lives_ok($$ insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
  values (md5('cancel-job-booking')::uuid, 9000, 'ZAR', 'refund:' || md5('cancel-job-booking')::uuid, md5('client')::uuid) $$, 'the refund of the booking itself is accepted');
update booking_refunds set status = 'sent', attempts = 1, provider_operation_id = 'r2' where booking_id = md5('cancel-job-booking')::uuid;
reset role;
select is((select count(*) from email_outbox where kind = 'refund_issued'), 2::bigint,
  'two refunds of one booking send two emails, and an unknown booking sends none');

-- one charge funds a booking or is paid back, never both
insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status) values (md5('late-job')::uuid, md5('client')::uuid, md5('category')::uuid, 'late', 'x', now(), 'SRID=4326;POINT(18.42 -33.92)', 'x', 10000, 'open');
insert into applications (id, job_id, worker_id, offering_id) values (md5('late-app')::uuid, md5('late-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid);
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at) values (md5('late-booking')::uuid, md5('late-job')::uuid, md5('late-app')::uuid, md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'awaiting_payment', now());
set local role jeeker_system;
insert into unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason) values ('kept-1', md5('late-booking')::uuid::text, md5('late-booking')::uuid, 11500, 'ZAR', 'not_payable');
select throws_ok($$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id) values (md5('late-booking')::uuid, 'hold', 11500, 'ZAR', 'kept-1') $$, '42501', null, 'a charge that is kept cannot become a hold');
select lives_ok($$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id) values (md5('late-booking')::uuid, 'hold', 11500, 'ZAR', 'other-1') $$, 'another charge can');
select throws_ok($$ insert into unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason) values ('kept-2', md5('late-booking')::uuid::text, md5('cancel-job-booking')::uuid, 11500, 'ZAR', 'not_payable') $$, '23514', null, 'the booking must be the one of the reference');
select throws_ok($$ insert into unmatched_charges (provider_event_id, reference, amount_cents, currency, reason) values ('kept-1', 'x', 1, 'ZAR', 'unknown_booking') $$, '23505', null, 'one row per charge');
select throws_ok('delete from unmatched_charges', '42501', null, 'system cannot delete');
reset role;
select throws_ok('delete from unmatched_charges', '55000', null, 'nobody can delete a kept charge');
select throws_ok('truncate unmatched_charges', '55000', null, 'nor empty the table');
select throws_ok($$ update unmatched_charges set amount_cents = 1 $$, '55000', null, 'nor change its amount');
select lives_ok($$ update unmatched_charges set status = 'failed', attempts = 8, last_error = 'x' where provider_event_id = 'kept-1' $$, 'its dispatch state can change');

set local role jeeker_readonly;
select throws_ok('select * from unmatched_charges', '42501', null, 'readonly cannot read them');
reset role;
set local role jeeker_app;
select throws_ok('select * from unmatched_charges', '42501', null, 'the app role cannot read them');
select pg_temp.act_as(md5('finance')::uuid::text);
select throws_ok('select * from unmatched_charges', '42501', null, 'a signed-in finance person cannot either');
reset role;

select * from finish();
rollback;

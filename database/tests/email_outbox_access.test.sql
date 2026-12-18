begin;
select plan(26);
\ir core_access_fixture.sql

update users set email = 'fixture-' || id || '@example.test'
where id in (md5('worker')::uuid, md5('client')::uuid, md5('stranger')::uuid, md5('suspended')::uuid);
update users set email_verified_at = now()
where id in (md5('worker')::uuid, md5('client')::uuid, md5('stranger')::uuid);

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok('select * from public.email_outbox', '42501', null, 'app cannot read outbox');
select throws_ok('update public.email_outbox set attempts = 1', '42501', null, 'app cannot update outbox');
select throws_ok('insert into public.email_outbox default values', '42501', null, 'app cannot enqueue directly');

set local role jeeker_readonly;
select throws_ok('select * from public.email_outbox', '42501', null, 'readonly cannot read outbox');
reset role;

-- Use the same preference gate and runtime identity as insertNotice().
insert into user_settings (user_id, notifications) values (md5('worker')::uuid, '{"hire":false}');
set local role jeeker_app;
set local app.system = 'off';
insert into notifications (user_id, kind, path)
select md5('worker')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid
where public.notice_enabled(md5('worker')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid, '{}');
reset role;
select is_empty('select id from email_outbox', 'disabled hire notice produces no email');

delete from user_settings where user_id = md5('worker')::uuid;
-- The system insertion policy permits a well-formed path without a booking.
set local role jeeker_system;
insert into notifications (user_id, kind, path)
values (md5('worker')::uuid, 'hire', '/bookings/' || md5('missing-booking')::uuid);
reset role;
select results_eq($$ select 1 from notifications where path = '/bookings/' || md5('missing-booking')::uuid $$,
  'values (1)', 'the notification survives the outbox trigger failure');
select is_empty('select id from email_outbox', 'the failed trigger did not enqueue an email');

set local role jeeker_app;
insert into notifications (user_id, kind, path)
select md5('worker')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid from generate_series(1,2);
reset role;

set local role jeeker_system;
insert into notifications (user_id, kind, path)
select md5(actor)::uuid, kind, '/bookings/' || md5('funded-job-booking')::uuid
from (values ('client','payment'), ('worker','payment'), ('worker','cancellation')) n(actor,kind);
select results_eq($$ update public.email_outbox set attempts = 1 where kind = 'hired' returning 1 $$,
  'values (1)', 'system can update exactly one claim');
select is((select attempts from email_outbox where kind = 'hired'), 1, 'the claim update persisted');
select throws_ok($$ update email_outbox set kind = 'job_completed' $$, '42501', null, 'system cannot update kind');
select throws_ok($$ update email_outbox set params = '{}' $$, '42501', null, 'system cannot update params');
select throws_ok($$ update email_outbox set user_id = md5('client')::uuid $$, '42501', null, 'system cannot update recipient');
select throws_ok('insert into email_outbox default values', '42501', null, 'system cannot enqueue directly');
select throws_ok('delete from email_outbox', '42501', null, 'system cannot delete');
select results_eq($$ select kind, user_id, params from email_outbox order by kind $$, $$
  values ('booking_cancelled', md5('worker')::uuid, '{"jobTitle":"funded-job"}'::jsonb),
         ('hired', md5('worker')::uuid, '{"jobTitle":"funded-job"}'::jsonb),
         ('payment_received', md5('client')::uuid, '{"jobTitle":"funded-job","cents":11500,"currency":"ZAR"}'::jsonb)
$$, 'notice mappings, client-only total, and deduplication');
update email_outbox set sent_at = now() where kind = 'hired';
select is((select params from email_outbox where kind = 'hired'), '{}'::jsonb, 'terminal system update clears params');
reset role;
select throws_ok($$
  insert into email_outbox (user_id, kind, dedupe_key, params, failed_at)
  values (md5('worker')::uuid, 'hired', 'finished-fixture', '{"jobTitle":"fixture"}', now())
$$, '23514', null, 'the table rejects finished rows with params');

savepoint event;
update bookings set status = 'marked_done' where id = md5('funded-job-booking')::uuid;
select results_eq($$ select user_id, params from email_outbox where kind = 'job_marked_done' $$,
  $$ values (md5('client')::uuid, '{"jobTitle":"funded-job"}'::jsonb) $$, 'mark done reaches client');
rollback to event;
select is_empty($$ select id from email_outbox where kind = 'job_marked_done' $$, 'event rollback removes the outbox row');

update bookings set status = 'marked_done' where id = md5('funded-job-booking')::uuid;
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'email-fixture-release'),
       (md5('funded-job-booking')::uuid, 'fee', 1500, 'ZAR', 'email-fixture-fee');
update bookings set status = 'completed' where id = md5('funded-job-booking')::uuid;
select results_eq($$ select user_id, params from email_outbox where kind = 'job_completed' $$,
  $$ values (md5('worker')::uuid, '{"jobTitle":"funded-job"}'::jsonb) $$, 'completion reaches worker');

insert into payouts (booking_id, amount_cents, currency, idempotency_key)
select id, price_cents, currency, 'payout:' || id from bookings where id = md5('funded-job-booking')::uuid;
insert into booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
select id, 2500, currency, 'refund:' || id, client_id from bookings where id = md5('cancel-job-booking')::uuid;
update payouts set status = 'sent', provider_operation_id = 'fixture-payout';
update booking_refunds set status = 'sent', provider_operation_id = 'fixture-refund';
select results_eq($$ select kind, user_id, params from email_outbox where kind in ('payout_released', 'refund_issued') order by kind $$, $$
  values ('payout_released', md5('worker')::uuid, '{"jobTitle":"funded-job","cents":10000,"currency":"ZAR"}'::jsonb),
         ('refund_issued', md5('client')::uuid, '{"jobTitle":"cancel-job","cents":2500,"currency":"ZAR"}'::jsonb)
$$, 'payout and refund use their actual amounts and parties');

insert into disputes (id, booking_id, raised_by, reason)
values (md5('email-dispute')::uuid, md5('cancel-job-booking')::uuid, md5('worker')::uuid, 'Fixture private dispute note');
update disputes set decision = 'split' where id = md5('email-dispute')::uuid;
select bag_eq($$ select kind, user_id, params from email_outbox where kind like 'dispute_%' $$, $$
  values ('dispute_opened', md5('client')::uuid, '{"jobTitle":"cancel-job"}'::jsonb),
         ('dispute_decided', md5('client')::uuid, '{"jobTitle":"cancel-job","outcome":"split"}'::jsonb),
         ('dispute_decided', md5('worker')::uuid, '{"jobTitle":"cancel-job","outcome":"split"}'::jsonb)
$$, 'dispute notices reach the right parties with only an outcome code');

insert into reports (reporter_id, target_user_id, reason, details)
select md5('client')::uuid, md5(target)::uuid, 'other', 'Fixture private report note'
from (values ('stranger'), ('worker'), ('suspended')) targets(target);
update reports set status = case target_user_id
  when md5('stranger')::uuid then 'dismissed'::report_status
  when md5('worker')::uuid then 'actioned'::report_status else 'closed'::report_status end;
select bag_eq($$ select user_id, params from email_outbox where kind = 'report_outcome' $$, $$
  values (md5('client')::uuid, '{"outcome":"closed"}'::jsonb),
         (md5('client')::uuid, '{"outcome":"actioned"}'::jsonb),
         (md5('client')::uuid, '{"outcome":"closed"}'::jsonb)
$$, 'all report decisions reach only the reporter without private details');

update users set suspended_at = now() where id = md5('worker')::uuid;
update users set suspended_at = null where id = md5('worker')::uuid;
update users set suspended_at = now() + interval '1 second' where id = md5('worker')::uuid;
update users set suspended_at = null where id in (md5('worker')::uuid, md5('suspended')::uuid);
set local role jeeker_app;
set local app.system = 'on';
set local app.user_id = '';
do $$ begin
  perform public.create_account_session(md5('stranger')::uuid, repeat('a', 64));
end $$;
select is((select state from public.begin_account_erasure(repeat('a', 64), repeat('b', 64))),
  'pending', 'real erasure clears the account and queues deletion');
reset role;
select bag_eq($$ select kind, user_id, to_email from email_outbox where kind like 'account_%' $$, $$
  values ('account_suspended', md5('worker')::uuid, null::text),
         ('account_restored', md5('worker')::uuid, null::text),
         ('account_suspended', md5('worker')::uuid, null::text),
         ('account_restored', md5('worker')::uuid, null::text),
         ('account_deleted', md5('stranger')::uuid, 'fixture-' || md5('stranger')::uuid || '@example.test')
$$, 'moderation cycles, suppression for erased and unverified users, and old verified deletion address');
select ok((select email is null and email_verified_at is null from users where id = md5('stranger')::uuid),
  'erasure cleared the users address');

select * from finish();
rollback;

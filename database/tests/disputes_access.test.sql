begin;
select plan(24);
\ir core_access_fixture.sql

update bookings
set status = 'marked_done', marked_done_at = now() - interval '3 days', auto_release_at = now() - interval '1 day'
where id = md5('cancel-job-booking')::uuid;

set local role jeeker_app;
set local app.system = 'off';

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('funded-job-booking')::uuid, md5('stranger')::uuid, 'A valid reason') $$,
  '42501', null, 'stranger cannot insert');

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('suspended-booking')::uuid, md5('suspended')::uuid, 'A valid reason') $$,
  '42501', null, 'suspended party cannot insert');

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('funded-job-booking')::uuid, md5('worker')::uuid, 'A valid reason') $$,
  '42501', null, 'client cannot impersonate worker');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('refunded-job-booking')::uuid, md5('client')::uuid, 'A valid reason') $$,
  '42501', null, 'client cannot dispute a refunded booking');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, ' short ') $$,
  '23514', null, 'reason must meet the trimmed minimum');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason, evidence)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'A valid reason', '["a","b","c","d","e","f"]') $$,
  '23514', null, 'six evidence keys are rejected');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, repeat('x', 1001)) $$,
  '23514', null, 'reason is at most 1000 characters');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason, evidence)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'A valid reason', '{}') $$,
  '23514', null, 'evidence must be an array');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason, evidence)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'A valid reason', '[5]') $$,
  '23514', null, 'evidence keys must be strings');
select throws_ok($$ insert into disputes (booking_id, raised_by, reason, evidence)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'A valid reason', jsonb_build_array(repeat('x', 301))) $$,
  '23514', null, 'evidence keys are at most 300 characters');
select throws_ok($$ update bookings set status = 'disputed' where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'party cannot dispute a booking without a dispute row');
select lives_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'A valid reason') $$,
  'client disputes a funded booking');
select is((select status::text from bookings where id = md5('funded-job-booking')::uuid),
  'disputed', 'insert freezes the booking');
select is((select count(*) from disputes), 1::bigint, 'client reads the dispute');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select is((select count(*) from disputes), 1::bigint, 'worker reads the client dispute');
select lives_ok($$ insert into disputes (booking_id, raised_by, reason, evidence)
  values (md5('cancel-job-booking')::uuid, md5('worker')::uuid, 'A valid reason', '["evidence.jpg"]') $$,
  'worker disputes a marked-done booking');

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty($$ select id from disputes $$, 'stranger cannot read disputes');
select set_config('app.user_id', md5('support')::uuid::text, true);
select is((select count(*) from disputes where booking_id in (md5('funded-job-booking')::uuid, md5('cancel-job-booking')::uuid)), 2::bigint, 'admin reads disputes');
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select ok(not has_table_privilege('jeeker_app', 'disputes', 'UPDATE')
  and not has_table_privilege('jeeker_app', 'disputes', 'DELETE'), 'app cannot change or delete disputes');

reset role;
select throws_ok($$ insert into disputes (booking_id, raised_by, reason)
  values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'A second reason') $$,
  '23505', null, 'booking has one dispute by unique constraint');

set local role jeeker_system;
select is((select count(*) from disputes where booking_id in (md5('funded-job-booking')::uuid, md5('cancel-job-booking')::uuid)), 2::bigint, 'system reads both disputes');
select is(public.release_booking(md5('cancel-job-booking')::uuid), 'invalid_state',
  'direct release refuses a disputed booking');

reset role;
select public.release_due_bookings();
select is((select status::text from bookings where id = md5('cancel-job-booking')::uuid),
  'disputed', 'sweep leaves the overdue booking disputed');
select ok(
  not exists (select 1 from ledger_entries where booking_id = md5('cancel-job-booking')::uuid and type in ('release', 'fee'))
  and not exists (select 1 from payouts where booking_id = md5('cancel-job-booking')::uuid),
  'sweep adds neither settlement entries nor a payout');

select * from finish();
rollback;

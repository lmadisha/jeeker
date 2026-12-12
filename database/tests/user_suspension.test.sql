begin;
select no_plan();
\ir core_access_fixture.sql

insert into public.users (id, phone, admin_level, suspended_at)
values (md5('inactive-moderator')::uuid, 'test:inactive-moderator', 'moderator', now());
insert into public.users (id, phone, admin_level) values (md5('other-support')::uuid, 'test:other-support', 'support');
insert into public.users (id, phone, admin_level) values (md5('other-super')::uuid, 'test:other-super', 'super_admin');
insert into public.users (id, phone, first_name, surname, date_of_birth, is_worker)
values (md5('long-reason')::uuid, 'test:long-reason', 'Long', 'Reason', '1990-01-01', true);
insert into public.reports (id, reporter_id, target_user_id, reason)
values (md5('report-on-worker')::uuid, md5('client')::uuid, md5('worker')::uuid, 'other');
insert into public.disputes (id, booking_id, raised_by, reason)
values (md5('open-dispute')::uuid, md5('funded-job-booking')::uuid, md5('client')::uuid, 'The work was not done.');
update public.users set payout_recipient = 'recipient-token' where id = md5('worker')::uuid;

set local role jeeker_app;
set local app.system = 'off';

-- Who may suspend.
select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok($$ select public.set_user_suspended(md5('client')::uuid, true, 'Spam') $$,
  '42501', null, 'support cannot suspend');
select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok($$ select public.set_user_suspended(md5('client')::uuid, true, 'Spam') $$,
  '42501', null, 'finance cannot suspend');
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ select public.set_user_suspended(md5('worker')::uuid, true, 'Spam') $$,
  '42501', null, 'a client cannot suspend');
select set_config('app.user_id', md5('inactive-moderator')::uuid::text, true);
select throws_ok($$ select public.set_user_suspended(md5('client')::uuid, true, 'Spam') $$,
  '42501', null, 'a suspended moderator cannot suspend');
select set_config('app.user_id', null, true);
select throws_ok($$ select public.set_user_suspended(md5('client')::uuid, true, 'Spam') $$,
  '42501', null, 'no signed-in actor cannot suspend');

-- A moderator suspends and restores an app user, with one audit row each.
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok($$ select public.set_user_suspended(md5('stranger')::uuid, true, '  Spam  ') $$,
  'a moderator can suspend');
select isnt((select suspended_at from public.users where id = md5('stranger')::uuid), null,
  'the account is suspended');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from public.audit_log where action = 'user.suspend' and target_id = md5('stranger')::uuid
            and actor_id = md5('moderator')::uuid and target_type = 'user' and details = '{"reason": "Spam"}'::jsonb),
  1::bigint, 'one audit row with the trimmed reason, actor is the caller');
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok($$ select public.set_user_suspended(md5('stranger')::uuid, true, 'Again') $$,
  'suspending twice is allowed');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from public.audit_log where action = 'user.suspend' and target_id = md5('stranger')::uuid),
  1::bigint, 'a repeat records nothing');
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok($$ select public.set_user_suspended(md5('stranger')::uuid, false, null) $$,
  'a moderator can restore');
select is((select suspended_at from public.users where id = md5('stranger')::uuid), null, 'the account is restored');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select details from public.audit_log where action = 'user.restore' and target_id = md5('stranger')::uuid),
  '{}'::jsonb, 'restoring without a reason stores no reason');
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok($$ select public.set_user_suspended(md5('stranger')::uuid, false, null) $$,
  'restoring twice is allowed');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from public.audit_log where action = 'user.restore' and target_id = md5('stranger')::uuid),
  1::bigint, 'a repeat restore records nothing');
select set_config('app.user_id', md5('moderator')::uuid::text, true);

-- Refusals.
select throws_ok($$ select public.set_user_suspended(md5('moderator')::uuid, true, 'Self') $$,
  'JK001', null, 'nobody suspends their own account');
select throws_ok($$ select public.set_user_suspended(gen_random_uuid(), true, 'Nobody') $$,
  'P0002', null, 'an unknown user is not found');
select throws_ok($$ select public.set_user_suspended(md5('support')::uuid, true, 'Staff') $$,
  'JK003', null, 'a moderator cannot suspend a staff account');
select throws_ok($$ select public.set_user_suspended(md5('super_admin')::uuid, true, 'Staff') $$,
  'JK003', null, 'a moderator cannot suspend a super admin');
select throws_ok($$ select public.set_user_suspended(md5('long-reason')::uuid, true, repeat('x', 501)) $$,
  '22023', null, 'a reason over 500 characters is refused');
select throws_ok($$ select public.set_user_suspended(null, true, 'x') $$,
  'P0002', null, 'a null target is not found');
select throws_ok($$ select public.set_user_suspended(md5('long-reason')::uuid, null, 'x') $$,
  '22023', null, 'a missing suspend flag is refused');
select is((select suspended_at from public.users where id = md5('support')::uuid), null,
  'a refused call changes nothing');

-- A super admin handles staff, but not their own row.
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select lives_ok($$ select public.set_user_suspended(md5('support')::uuid, true, 'Left the team') $$,
  'a super admin can suspend a staff account');
select is((select count(*) from public.audit_log where action = 'user.suspend' and target_id = md5('support')::uuid),
  1::bigint, 'the staff suspension is audited');
select lives_ok($$ select public.set_user_suspended(md5('support')::uuid, false, null) $$,
  'a super admin can restore a staff account');
select throws_ok($$ select public.set_user_suspended(md5('super_admin')::uuid, true, 'Self') $$,
  'JK001', null, 'a super admin cannot suspend themselves');

-- No direct update of suspended_at, for any admin level.
select throws_ok($$ update public.users set suspended_at = now() where id = md5('client')::uuid $$,
  '42501', null, 'a moderator cannot set suspended_at directly');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok($$ update public.users set suspended_at = now() where id = md5('client')::uuid $$,
  '42501', null, 'a super admin cannot set suspended_at directly either');
select lives_ok($$ select public.set_user_suspended(md5('other-super')::uuid, true, 'Rotation') $$,
  'a super admin can suspend another super admin');
select lives_ok($$ select public.set_user_suspended(md5('other-super')::uuid, false, null) $$,
  'and restore them');
select set_config('app.user_id', md5('moderator')::uuid::text, true);

-- The audit table cannot be forged for these actions by a moderator.
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'user.suspend', 'user', md5('client')::uuid) $$,
  '42501', null, 'a moderator cannot write the entry without the function');

-- History counts: any active admin, one user at a time.
select set_config('app.user_id', md5('support')::uuid::text, true);
select is((select jobs_posted from public.admin_user_history(md5('client')::uuid)), 10::bigint,
  'support sees the jobs a client posted');
select is((select bookings_as_client from public.admin_user_history(md5('client')::uuid)), 5::bigint,
  'support sees bookings as client');
select is((select bookings_as_worker from public.admin_user_history(md5('worker')::uuid)), 4::bigint,
  'support sees bookings as worker');
select is((select open_disputes from public.admin_user_history(md5('worker')::uuid)), 1::bigint,
  'support sees open disputes on the user''s bookings');
select is((select reports_against from public.admin_user_history(md5('worker')::uuid)), 1::bigint,
  'support sees reports filed against the user');
select is((select completed_bookings from public.admin_user_history(md5('worker')::uuid)), 0::bigint,
  'no completed bookings in the fixture');
select is((select has_payout_account from public.admin_user_history(md5('worker')::uuid)), true,
  'the payout account shows as a boolean only');
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select count(*) from public.admin_user_history(md5('worker')::uuid)), 1::bigint,
  'finance can read history');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is((select count(*) from public.admin_user_history(md5('worker')::uuid)), 0::bigint,
  'a client gets no history');
select set_config('app.user_id', md5('inactive-moderator')::uuid::text, true);
select is((select count(*) from public.admin_user_history(md5('worker')::uuid)), 0::bigint,
  'a suspended admin gets no history');

-- System mode may still write suspended_at, and the definer function refuses it as an actor.
set local app.system = 'on';
select set_config('app.user_id', '', true);
select lives_ok($$ update public.users set suspended_at = now() where id = md5('long-reason')::uuid $$,
  'system context can still update suspended_at');
select throws_ok($$ select public.set_user_suspended(md5('client')::uuid, true, 'Spam') $$,
  '42501', null, 'system mode is not an admin actor');
set local app.system = 'off';

reset role;
select is(has_function_privilege('jeeker_readonly', 'public.set_user_suspended(uuid, boolean, text)', 'execute'),
  false, 'the read-only role cannot execute the suspension function');
select is(has_function_privilege('jeeker_app', 'public.set_user_suspended(uuid, boolean, text)', 'execute'),
  true, 'the API role can execute it');
select is(has_function_privilege('jeeker_readonly', 'public.admin_user_history(uuid)', 'execute'),
  false, 'the read-only role cannot execute the history function');

select * from finish();
rollback;

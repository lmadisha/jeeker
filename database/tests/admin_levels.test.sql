begin;
select no_plan();
\ir core_access_fixture.sql

insert into public.users (id, phone, admin_level, suspended_at)
values (md5('inactive-super')::uuid, 'test:inactive-super', 'super_admin', now());
insert into public.users (id, phone) values (md5('new-staff')::uuid, 'test:new-staff');
insert into public.users (id, phone, admin_level) values (md5('other-super')::uuid, 'test:other-super', 'super_admin');

-- The audit check is a format: any lowercase action and target type, nothing else.
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'some_thing.done_now', 'any_thing', md5('client')::uuid) $$,
  'the owner role is not limited to the old list'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'NoDot', 'user', md5('client')::uuid) $$,
  '23514', null, 'an action must be word.word in lowercase'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'user.set', 'Bad Type', md5('client')::uuid) $$,
  '23514', null, 'a target type must be lowercase words'
);

set local role jeeker_app;
set local app.system = 'off';

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job.release', 'job', md5('client')::uuid) $$,
  'a moderator can append a listed action as themselves'
);
select throws_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$,
  '42501', null, 'a moderator cannot change a level');
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'admin_level.set', 'user', md5('client')::uuid) $$,
  '42501', null, 'a moderator cannot forge an admin level entry');
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'some_thing.done_now', 'any_thing', md5('client')::uuid) $$,
  '42501', null, 'a moderator cannot insert an unknown well-formed action');

select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$,
  '42501', null, 'finance cannot change a level');
select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$,
  '42501', null, 'support cannot change a level');
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$,
  '42501', null, 'a client cannot change a level');
select set_config('app.user_id', md5('inactive-super')::uuid::text, true);
select throws_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$,
  '42501', null, 'a suspended super admin cannot change a level');

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select lives_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$, 'a super admin can grant a level');
select is((select admin_level::text from users where id = md5('new-staff')::uuid), 'support', 'the level is set');
select is(
  (select details from audit_log where action = 'admin_level.set' and target_id = md5('new-staff')::uuid),
  '{"from": null, "to": "support"}'::jsonb, 'the grant is audited with from and to'
);
select lives_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'support') $$, 'the same level again is accepted');
select is((select count(*) from audit_log where action = 'admin_level.set'), 1::bigint, 'a repeat leaves no second entry');
select lives_ok($$ select public.set_admin_level(md5('new-staff')::uuid, 'finance') $$, 'a super admin can change a level');
select lives_ok($$ select public.set_admin_level(md5('new-staff')::uuid, null) $$, 'a super admin can remove a level');
select is((select admin_level::text from users where id = md5('new-staff')::uuid), null, 'the level is removed');
select is(
  (select details from audit_log where action = 'admin_level.set' and target_id = md5('new-staff')::uuid
    order by created_at desc, id desc limit 1),
  '{"from": "finance", "to": null}'::jsonb, 'the removal is audited'
);
select is((select count(*) from audit_log where action = 'admin_level.set'), 3::bigint, 'each change left one entry');

select is((select actor_id from audit_log where action = 'admin_level.set' limit 1), md5('super_admin')::uuid,
  'the audit entry names the caller');
select is(has_function_privilege('jeeker_app', 'public.set_admin_level(uuid, public.admin_level)', 'execute'), true,
  'the app role can run it');
select throws_ok($$ select public.set_admin_level(md5('super_admin')::uuid, 'support') $$,
  'JK001', null, 'a super admin cannot change their own level');
select throws_ok($$ select public.set_admin_level(md5('client')::uuid, 'support') $$,
  'JK002', null, 'a client cannot be given a level');
select throws_ok($$ select public.set_admin_level(md5('worker')::uuid, null) $$,
  'JK002', null, 'a worker cannot be given a level');
select throws_ok($$ select public.set_admin_level(md5('nobody')::uuid, 'support') $$,
  'P0002', null, 'an unknown user is refused');
select is((select count(*) from audit_log where action = 'admin_level.set'), 3::bigint, 'refusals leave no entry');

select lives_ok($$ select public.set_admin_level(md5('other-super')::uuid, 'support') $$,
  'a super admin can demote another super admin');

reset role;
select is(has_function_privilege('public', 'public.set_admin_level(uuid, public.admin_level)', 'execute'), false,
  'public cannot run it');

select * from finish();
rollback;

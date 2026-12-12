begin;
select plan(28);
\ir core_access_fixture.sql
update users set payout_recipient = 'other-fixture-token' where id = md5('worker')::uuid;
update users set payout_recipient = 'own-fixture-token' where id = md5('client')::uuid;

set local role jeeker_app;

-- SELECT
set local app.system = 'off';
set local app.user_id = '';
select is_empty(
  $$ select 1 from users where id = md5('worker')::uuid $$,
  'anonymous sessions cannot read users'
);
select is_empty(
  $$ select * from public.current_user_private_fields() $$,
  'an anonymous session cannot retrieve private fields'
);
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from users where id = md5('client')::uuid $$,
  'an actor can read their own account'
);
select isnt_empty(
  $$ select 1 from users where id = md5('worker')::uuid $$,
  'an active actor can find another profile'
);

select throws_ok(
  $$ select payout_recipient from users where id = md5('worker')::uuid $$,
  '42501', null, 'an actor cannot read another payout token'
);
select throws_ok(
  $$ select date_of_birth from users where id = md5('client')::uuid $$,
  '42501', null, 'private birth dates require the owner function'
);
select results_eq(
  $$ select date_of_birth, payout_recipient from public.current_user_private_fields() $$,
  $$ values (date '1990-01-01', 'own-fixture-token'::text) $$,
  'the owner function returns exactly the current actor private fields'
);

-- INSERT
select throws_ok(
  $$ insert into users (id, phone, first_name, surname, date_of_birth)
     values (md5('new-user')::uuid, 'test:new-user', 'New', 'Fixture', '1990-01-01') $$,
  '42501', null, 'a signed-in actor cannot provision an account'
);
set local app.system = 'on';
set local app.user_id = '';
select lives_ok(
  $$ insert into users (id, phone, first_name, surname, date_of_birth)
     values (md5('new-user')::uuid, 'test:new-user', 'New', 'Fixture', '1990-01-01') $$,
  'system can provision an account'
);

-- UPDATE
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ update users set first_name = 'Edited' where id = md5('worker')::uuid returning id $$,
  'an active owner can edit their profile'
);
select is_empty(
  $$ update users set first_name = 'Edited' where id = md5('client')::uuid returning id $$,
  'an actor cannot edit another profile'
);
select throws_ok(
  $$ update users set id_verified = true where id = md5('worker')::uuid returning id $$,
  '42501', null, 'an owner cannot directly change id_verified'
);
select throws_ok(
  $$ update users set suspended_at = now() where id = md5('worker')::uuid returning id $$,
  '42501', null, 'an owner cannot directly change suspended_at'
);
select throws_ok(
  $$ update users set admin_level = 'finance' where id = md5('worker')::uuid returning id $$,
  '42501', null, 'an owner cannot directly change admin_level'
);
select throws_ok(
  $$ update users set payout_recipient = 'fixture-token' where id = md5('worker')::uuid returning id $$,
  '42501', null, 'an owner cannot directly change payout_recipient'
);
select throws_ok(
  $$ update users set date_of_birth = '1999-01-01' where id = md5('worker')::uuid $$,
  '42501', null, 'an owner cannot change their birth date'
);
select throws_ok(
  $$ update users set country = 'GB' where id = md5('worker')::uuid $$,
  '42501', null, 'an owner cannot change their country'
);
set local app.system = 'off';
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select isnt_empty(
  $$ update users set id_verified = true where id = md5('worker')::uuid returning id $$,
  'a moderator can verify accounts'
);
select throws_ok(
  $$ update users set suspended_at = now() where id = md5('worker')::uuid returning id $$,
  '42501', null, 'a moderator cannot suspend with a direct update'
);
select throws_ok(
  $$ update users set admin_level = 'finance' where id = md5('moderator')::uuid returning id $$,
  '42501', null, 'a moderator cannot change their own admin level'
);
select throws_ok(
  $$ update users set first_name = 'Edited' where id = md5('client')::uuid returning id $$,
  '42501', null, 'moderation does not allow editing another profile'
);
select throws_ok(
  $$ update users set date_of_birth = '1999-01-01' where id = md5('client')::uuid $$,
  '42501', null, 'a moderator cannot change another user birth date'
);
set local app.system = 'off';
select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty(
  $$ update users set id_verified = true where id = md5('client')::uuid returning id $$,
  'support cannot verify accounts'
);
set local app.system = 'off';
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select isnt_empty(
  $$ update users set admin_level = 'finance' where id = md5('support')::uuid returning id $$,
  'a super admin can assign an admin level'
);
select throws_ok(
  $$ update users set country = 'GB' where id = md5('client')::uuid $$,
  '42501', null, 'a super admin cannot change another user country'
);
select is_empty(
  $$ select * from public.user_private_fields(md5('worker')::uuid) $$,
  'a super admin in user context cannot retrieve private fields through the system reader'
);
set local app.system = 'on';
set local app.user_id = '';
select results_eq(
  $$ select date_of_birth, payout_recipient from public.user_private_fields(md5('worker')::uuid) $$,
  $$ values (date '1990-01-01', 'other-fixture-token'::text) $$,
  'system can read the requested user private fields'
);
select isnt_empty(
  $$ update users set payout_recipient = 'fixture-token' where id = md5('worker')::uuid returning id $$,
  'system can write a payout token'
);

select * from finish();
rollback;

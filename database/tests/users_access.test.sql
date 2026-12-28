begin;
select plan(24);
\ir core_access_fixture.sql
update users set payout_recipient = 'other-fixture-token' where id = md5('worker')::uuid;
update users set payout_recipient = 'own-fixture-token' where id = md5('client')::uuid;

set local role jeeker_app;

-- SELECT
set local app.user_id = '';
select is_empty(
  $$ select 1 from users where id = md5('worker')::uuid $$,
  'anonymous sessions cannot read users'
);
select is_empty(
  $$ select * from public.current_user_private_fields() $$,
  'an anonymous session cannot retrieve private fields'
);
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

-- UPDATE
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
select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty(
  $$ update users set id_verified = true where id = md5('client')::uuid returning id $$,
  'support cannot verify accounts'
);
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok(
  $$ update users set admin_level = 'finance' where id = md5('support')::uuid returning id $$,
  '42501', null, 'a super admin changes a level only through set_admin_level()'
);
select throws_ok(
  $$ update users set country = 'GB' where id = md5('client')::uuid $$,
  '42501', null, 'a super admin cannot change another user country'
);

select * from finish();
rollback;

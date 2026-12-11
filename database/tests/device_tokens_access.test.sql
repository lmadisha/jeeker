begin;
select plan(21);
\ir core_access_fixture.sql

insert into public.device_tokens (user_id, token, platform) values
  (md5('stranger')::uuid, 'other-token', 'ios'),
  (md5('suspended')::uuid, 'suspended-token', 'android');

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select lives_ok(
  $$ insert into device_tokens (user_id, token, platform)
     values (md5('worker')::uuid, 'own-token', 'android') $$,
  'an active user can register their own device'
);
select results_eq($$ select token from device_tokens $$, $$ values ('own-token'::text) $$, 'only own rows are visible');
select isnt_empty($$ update device_tokens set platform = 'ios' returning token $$, 'the owner can update their device');
select throws_ok(
  $$ update device_tokens set user_id = md5('stranger')::uuid $$,
  '42501', null, 'an owner cannot give their row another owner'
);
select throws_ok(
  $$ insert into device_tokens (user_id, token, platform)
     values (md5('stranger')::uuid, 'third-token', 'ios') $$,
  '42501', null, 'a user cannot register a device for another account'
);
select is_empty($$ update device_tokens set platform = 'ios' where token = 'other-token' returning token $$, 'another user cannot update a device');
select is_empty($$ delete from device_tokens where token = 'other-token' returning token $$, 'another user cannot delete a device');
select isnt_empty($$ delete from device_tokens where token = 'own-token' returning token $$, 'an active owner can delete their device');

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select results_eq($$ select token from device_tokens $$, $$ values ('suspended-token'::text) $$, 'a suspended user only sees their own row');
select throws_ok(
  $$ insert into device_tokens (user_id, token, platform)
     values (md5('suspended')::uuid, 'new-token', 'android') $$,
  '42501', null, 'a suspended user cannot register a device'
);
select is_empty($$ update device_tokens set platform = 'ios' returning token $$, 'a suspended user cannot update a device');
select is_empty($$ delete from device_tokens where token = 'other-token' returning token $$, 'a suspended user cannot delete another device');
select isnt_empty($$ delete from device_tokens where token = 'suspended-token' returning token $$, 'a suspended user can delete their device');

set local app.user_id = '';
select is_empty($$ select token from device_tokens $$, 'anonymous cannot see devices');
select throws_ok(
  $$ insert into device_tokens (user_id, token, platform)
     values (md5('worker')::uuid, 'anonymous-token', 'ios') $$,
  '42501', null, 'anonymous cannot insert devices'
);
select is_empty($$ update device_tokens set platform = 'android' returning token $$, 'anonymous cannot update devices');
select is_empty($$ delete from device_tokens returning token $$, 'anonymous cannot delete devices');

set local app.system = 'on';
select isnt_empty($$ select token from device_tokens $$, 'the system can read another account’s devices');
select throws_ok(
  $$ insert into device_tokens (user_id, token, platform)
     values (md5('worker')::uuid, 'system-token', 'android') $$,
  '42501', null, 'the system cannot register a device'
);
select is_empty($$ update device_tokens set platform = 'android' returning token $$, 'the system cannot update devices');
select isnt_empty($$ delete from device_tokens returning token $$, 'the system can prune devices');

select * from finish();
rollback;

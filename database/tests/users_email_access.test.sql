begin;
select plan(29);
\ir core_access_fixture.sql

update users set email = 'owner@example.net', email_verified_at = null where id = md5('client')::uuid;

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select results_eq($$ select * from public.current_user_email() $$,
  $$ values ('owner@example.net'::text, false) $$, 'owner reads the saved address and verification state');
select is(public.confirm_own_email('owner@example.net'), 'verified', 'owner can confirm the current address');
select is(public.confirm_own_email('owner@example.net'), 'verified', 'reconfirming the same address succeeds');
select throws_ok($$ select email from users where id = md5('client')::uuid $$,
  '42501', null, 'owner must use the address function');
select ok((select email_verified from public.current_user_email()), 'confirmation sets verification');
select throws_ok($$ update users set email_verified_at = now() where id = md5('client')::uuid $$,
  '42501', null, 'owner cannot set verification directly');
select throws_ok($$ update users set email = 'invalid' where id = md5('client')::uuid $$,
  '23514', null, 'database refuses an invalid address');
select lives_ok($$ update users set email = 'changed@example.net' where id = md5('client')::uuid $$,
  'owner can change the address');
select is(public.confirm_own_email('owner@example.net'), 'stale', 'stale confirmation makes no change');
select ok(not (select email_verified from public.current_user_email()), 'changing the address clears verification');
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select lives_ok($$ update users set email = 'changed@example.net' where id = md5('stranger')::uuid $$,
  'two accounts can save the same unverified address');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is(public.confirm_own_email('changed@example.net'), 'verified', 'the first account to confirm wins');

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select throws_ok($$ select email from users where id = md5('client')::uuid $$,
  '42501', null, 'another active account cannot read the column');
select throws_ok($$ select email_verified_at from users where id = md5('client')::uuid $$,
  '42501', null, 'another active account cannot read the verification timestamp');
select ok(not public.user_email_verified(md5('client')::uuid), 'stranger cannot probe a verified account');
select is(public.confirm_own_email('changed@example.net'), 'taken', 'the second account cannot confirm');

reset role;
select throws_ok($$ update users set email_verified_at = now()
  where id in (md5('client')::uuid, md5('stranger')::uuid) $$,
  '23505', null, 'even a superuser cannot create two verified rows for the same address');
update users set email = 'applicant@example.net' where id = md5('worker')::uuid;
update users set email_verified_at = now() where id = md5('worker')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('client')::uuid::text, true);
select ok(public.user_email_verified(md5('worker')::uuid), 'client sees verification for a worker who applied');
reset role;
update public.users set is_worker = false where id = md5('worker')::uuid;
set local role jeeker_app;
select ok(public.user_email_verified(md5('worker')::uuid), 'client sees verification for an applicant after a role switch');
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select ok(not public.user_email_verified(md5('worker')::uuid), 'an unrelated user cannot see a role-switched applicant verification');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok($$ update users set email = 'changed-by-staff@example.net' where id = md5('client')::uuid $$,
  '42501', null, 'moderator cannot change another account address');

set local app.user_id = '';
select is_empty($$ select * from public.current_user_email() $$, 'a connection without an actor reads nothing');
select ok(not public.user_email_verified(md5('client')::uuid), 'a connection without an actor sees no verification');

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select ok(not public.user_email_verified(md5('client')::uuid), 'a suspended actor sees no verification');
set local app.user_id = '';
set local app.system = 'on';
select ok(public.user_email_verified(md5('client')::uuid), 'API system context can check verification');
select throws_ok($$ insert into users (phone, email_verified_at) values ('test:forged', now()) $$,
  '42501', null, 'API system context cannot insert verification');

set local role jeeker_readonly;
select throws_ok($$ select * from public.current_user_email() $$,
  '42501', null, 'readonly cannot execute the address function');

set local role jeeker_system;
select results_eq($$ select email from users where id = md5('client')::uuid $$,
  $$ values ('changed@example.net'::text) $$, 'system role can read an address');
select throws_ok($$ select phone from users where id = md5('client')::uuid $$,
  '42501', null, 'system role cannot read the phone column');

select * from finish();
rollback;

begin;
select plan(40);
\ir core_access_fixture.sql

select throws_ok($$ insert into public.users default values $$,
  '23514', null, 'an account needs a sign-in identity');
select lives_ok($$ insert into public.users (id, email, email_verified_at)
  values (md5('identity-fixture')::uuid, 'identity@example.net', now()) $$, 'a verified email can be the only identity');
update public.users set pending_email = 'next@example.net' where email = 'identity@example.net';
update public.users set phone = 'erased:' || id, erased_at = now() where email = 'identity@example.net';
select ok(exists (select 1 from public.users where id = md5('identity-fixture')::uuid
  and erased_at is not null and phone = 'erased:' || id and email is null and email_verified_at is null and pending_email is null),
  'erasure replaces the phone and clears both addresses');

insert into public.users (id, email, email_verified_at)
values (md5('email-account')::uuid, 'current@example.net', now());
insert into public.users (id, email, email_verified_at, suspended_at)
values (md5('suspended-email')::uuid, 'suspended@example.net', now(), now());
select throws_ok($$ update public.users set pending_email = 'bad address'
  where id = md5('email-account')::uuid $$, '23514', null, 'pending email must have the expected shape');
select is((select proowner::regrole::text from pg_proc
  where oid = 'public.confirm_own_email(text)'::regprocedure), 'jeeker_migrator',
  'email confirmation runs as the owner required by the verification trigger');

set local role jeeker_app;
select set_config('app.user_id', md5('email-account')::uuid::text, true);
select throws_ok($$ select public.sign_in_by_email('fresh@example.net') $$, '42501', null, 'requests cannot sign in by email');
select ok(not public.user_has_phone(md5('email-account')::uuid), 'a null phone is absent');
select ok(not public.user_has_phone(md5('worker')::uuid), 'a stranger cannot check a worker phone');
select is(public.confirm_account_phone(md5('suspended-email')::uuid, 'test:unused'), 'stale',
  'an actor cannot attach a phone to another account');
select lives_ok($$ update public.users set pending_email = 'next@example.net'
  where id = md5('email-account')::uuid $$, 'email-only account can save a pending address');
select is(public.current_user_pending_email(), 'next@example.net', 'an actor can read their own pending address');
select results_eq($$ update public.users set pending_email = 'next@example.net'
  where id = md5('worker')::uuid returning id $$, $$ select null::uuid where false $$,
  'app cannot update another account pending email');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is(public.current_user_pending_email(), null::text, 'other actors cannot read the pending email');
select set_config('app.user_id', md5('email-account')::uuid::text, true);
select is(public.confirm_own_email('next@example.net'), 'verified', 'owner can verify the pending address');
select results_eq($$ select * from public.current_user_email() $$,
  $$ values ('next@example.net'::text, true) $$, 'new address replaces the old verified identity');
select set_config('app.user_id', md5('client')::uuid::text, true);
select ok(public.user_has_phone(md5('client')::uuid), 'an actor can check their own phone');
select ok(public.user_has_phone(md5('worker')::uuid), 'a client can check an applicant phone');
reset role;
update public.users set is_worker = false where id = md5('worker')::uuid;
set local role jeeker_app;
select ok(public.user_has_phone(md5('worker')::uuid), 'a client can check an applicant phone after a role switch');
select is(public.confirm_account_phone(md5('client')::uuid, 'test:unused'), 'stale',
  'an existing phone cannot be replaced');
select is(public.confirm_account_phone(md5('client')::uuid, (select phone from public.users where id = md5('client')::uuid)),
  'verified', 'confirming the already-linked phone again succeeds');

select set_config('app.user_id', md5('suspended-email')::uuid::text, true);
select is(public.confirm_account_phone(md5('suspended-email')::uuid, 'test:unused'), 'stale',
  'a suspended owner cannot confirm a phone');
select set_config('app.user_id', md5('identity-fixture')::uuid::text, true);
select is(public.confirm_account_phone(md5('identity-fixture')::uuid, 'test:unused'), 'stale',
  'an erased owner cannot confirm a phone');
select is(public.current_user_pending_email(), null::text, 'an erased actor has no pending email');

set local app.user_id = '';
set local app.system = 'on';
select ok(not public.user_has_phone(md5('worker')::uuid), 'the old system flag cannot check a phone');
set local role jeeker_system;
select is(public.sign_in_by_email('next@example.net'), md5('email-account')::uuid, 'sign-in reuses the verified account');
select ok(public.sign_in_by_email('identity@example.net') <> md5('identity-fixture')::uuid,
  'sign-in after erasure creates a different account');
select ok(public.sign_in_by_email('fresh@example.net') is not null, 'system can create an email account');
reset role;
select set_config('fixture.email_account_id', (select id::text from public.users where email = 'fresh@example.net'), true);
set local role jeeker_system;
select is(public.sign_in_by_email('fresh@example.net'), current_setting('fixture.email_account_id')::uuid,
  'repeat system sign-in returns the same new account');
select ok(public.sign_in_by_phone('test:new-phone') is not null, 'a new phone number creates an account');
reset role;
select set_config('fixture.phone_account_id', (select id::text from public.users where phone = 'test:new-phone'), true);
set local role jeeker_system;
select is(public.sign_in_by_phone('test:new-phone'), current_setting('fixture.phone_account_id')::uuid,
  'the same phone number gives the same account');
set local role jeeker_app;
select throws_ok($$ select public.sign_in_by_phone('test:new-phone') $$, '42501', null, 'requests cannot sign in by phone');

reset role;
select set_config('fixture.duplicate_phone', (select phone from public.users where id = md5('client')::uuid), true);
set local role jeeker_app;
select set_config('app.user_id', md5('email-account')::uuid::text, true);
select is(public.confirm_account_phone(md5('email-account')::uuid, current_setting('fixture.duplicate_phone')), 'taken',
  'another account already owns the phone');
select is(public.confirm_account_phone(md5('email-account')::uuid, 'test:unused'), 'verified',
  'the owner can confirm a phone on a phone-less account');
update public.users set pending_email = 'direct@example.net' where id = md5('email-account')::uuid;
update public.users set email = 'direct@example.net', pending_email = null where id = md5('email-account')::uuid;
select results_eq($$ select * from public.current_user_email() $$,
  $$ values ('direct@example.net'::text, false) $$, 'a direct app update clears email verification');

select throws_ok($$ select * from public.sign_in_attempts $$, '42501', null, 'app cannot read attempts');
set local role jeeker_readonly;
select ok(not exists (
  select from unnest(array['current_user_pending_email()', 'sign_in_by_email(text)', 'sign_in_by_phone(text)',
    'confirm_account_phone(uuid,text)', 'user_has_phone(uuid)']) as fn(signature)
  where has_function_privilege(current_user, 'public.' || signature, 'EXECUTE')
), 'readonly cannot execute the new identity functions');
select throws_ok($$ select * from public.sign_in_attempts $$, '42501', null, 'readonly cannot read attempts');
set local role jeeker_system;
select lives_ok($$ insert into public.sign_in_attempts values
  (repeat('a', 64), now(), 0, now() + interval '10 minutes') $$, 'system can insert attempts');
select lives_ok($$ update public.sign_in_attempts set wrong_count = wrong_count + 1 where key = repeat('a', 64) $$, 'system can update attempts');
select results_eq($$ delete from public.sign_in_attempts where key = repeat('a', 64) returning wrong_count $$,
  $$ values (1) $$, 'system can read and delete attempts');
select * from finish();
rollback;

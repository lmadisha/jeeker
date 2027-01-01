begin;
select plan(36);

insert into public.users (id, phone)
values (md5('other')::uuid, 'test:other'), (md5('bystander')::uuid, 'test:bystander');
insert into public.users (id, phone, suspended_at) values (md5('suspended')::uuid, 'test:suspended', now());
insert into public.users (id, phone, admin_level) values (md5('staff')::uuid, 'test:staff', 'support');
insert into public.users (id, phone) values (md5('deleted')::uuid, 'test:deleted');
update public.users set erased_at = now(), phone = 'erased:' || id where id = md5('deleted')::uuid;

set local role jeeker_app;
select throws_ok($$ select * from public.auth_identities $$, '42501', null, 'a request cannot read identities');
select throws_ok($$ select public.sign_in_by_provider('google', 'a') $$, '42501', null, 'a request cannot sign in by provider');
select throws_ok($$ select public.add_sign_in_provider('s', 'google', 'a', now()) $$, '42501', null, 'a request cannot add a provider');
set local role jeeker_readonly;
select throws_ok($$ select * from public.auth_identities $$, '42501', null, 'reporting cannot read identities');
select throws_ok($$ select public.sign_in_by_provider('google', 'a') $$, '42501', null, 'reporting cannot sign in by provider');
select throws_ok($$ select public.add_sign_in_provider('s', 'google', 'a', now()) $$, '42501', null, 'reporting cannot add a provider');

set local role jeeker_system;
select throws_ok($$ select * from public.auth_identities $$, '42501', null, 'the system role reads only through the functions');
select is(public.sign_in_by_provider('google', 'unknown'), null::uuid, 'an unknown Google account finds nobody');

-- An account opened by email, and one opened by phone.
select public.sign_in_by_email('social@example.net') as email_id, public.sign_in_by_phone('test:social') as phone_id \gset
select ok(public.create_account_session(:'email_id'::uuid, repeat('1', 64)), 'the email account signs in');
select ok(public.create_account_session(:'phone_id'::uuid, repeat('2', 64)), 'the phone account signs in');
select ok(public.add_sign_in_provider(repeat('1', 64), 'google', 'by-email', now()), 'Google is added after an email sign-in');
select is(public.sign_in_by_provider('google', 'by-email'), :'email_id'::uuid, 'it finds the same account');
select ok(public.add_sign_in_provider(repeat('2', 64), 'google', 'by-phone', now()), 'Google is added after a phone sign-in');
select is(public.sign_in_by_provider('google', 'by-phone'), :'phone_id'::uuid, 'it finds the same account');
select ok(public.add_sign_in_provider(repeat('1', 64), 'google', 'by-email', now()), 'adding it again is true');
select ok(not public.add_sign_in_provider(repeat('1', 64), 'google', 'second', now()), 'no second Google account on one account');
select ok(not public.add_sign_in_provider(repeat('2', 64), 'google', 'by-email', now()), 'no Google account on two accounts');

select ok(public.create_account_session(md5('staff')::uuid, repeat('3', 64))
  and public.create_account_session(md5('suspended')::uuid, repeat('4', 64))
  and public.create_account_session(md5('other')::uuid, repeat('5', 64))
  and public.create_account_session(md5('bystander')::uuid, repeat('6', 64)), 'sessions for the refused cases');
select ok(not public.add_sign_in_provider(repeat('3', 64), 'google', 'staff', now()), 'staff get no Google');
select ok(not public.add_sign_in_provider(repeat('4', 64), 'google', 'suspended', now()), 'a suspended account gets no Google');
reset role;
insert into public.account_sessions (digest, user_id, expires_at) values
  (repeat('7', 64), md5('deleted')::uuid, now() + interval '1 day'),
  (repeat('a', 64), md5('bystander')::uuid, now() - interval '1 second');
update public.account_sessions set created_at = now() - interval '16 minutes' where digest = repeat('5', 64);
set local role jeeker_system;
select ok(not public.add_sign_in_provider(repeat('7', 64), 'google', 'deleted', now()), 'a deleted account gets no Google');
select ok(not public.add_sign_in_provider(repeat('8', 64), 'google', 'nobody', now()), 'an unknown session adds nothing');
select ok(not public.add_sign_in_provider(repeat('5', 64), 'google', 'late', now() - interval '1 hour'), 'a session of 16 minutes adds nothing');
select ok(not public.add_sign_in_provider(repeat('a', 64), 'google', 'expired', now()), 'an expired session adds nothing');

reset role;
update public.users set suspended_at = now() where id = :'phone_id'::uuid;
set local role jeeker_system;
select is(public.sign_in_by_provider('google', 'by-phone'), :'phone_id'::uuid, 'a later suspension keeps sign-in, as with codes');

reset role;
update public.users set admin_level = 'support' where id in (:'email_id'::uuid, md5('other')::uuid);
select is_empty($$ select 1 from public.auth_identities where subject = 'by-email' $$, 'becoming staff removes Google');
select is_empty($$ select 1 from public.account_sessions where digest = repeat('1', 64) $$, 'and ends the sessions');
select isnt_empty($$ select 1 from public.account_sessions where digest = repeat('5', 64) $$, 'staff without Google keep their session');
select isnt_empty($$ select 1 from public.account_sessions where digest = repeat('6', 64) $$, 'others keep their session');
select isnt_empty($$ select 1 from public.auth_identities where subject = 'by-phone' $$, 'others keep Google');
-- Rows that nothing leaves behind today: the lookup refuses them by itself.
insert into public.auth_identities (provider, subject, user_id)
values ('google', 'staff-row', md5('staff')::uuid), ('google', 'deleted-row', md5('deleted')::uuid);
set local role jeeker_system;
select is(public.sign_in_by_provider('google', 'staff-row'), null::uuid, 'staff are not found, even with a row');
select is(public.sign_in_by_provider('google', 'deleted-row'), null::uuid, 'nor is a deleted account');
select ok(not public.create_provider_session(md5('staff')::uuid, repeat('b', 64), 'google', 'staff-row', now()), 'staff get no session from it');
select ok(not public.create_provider_session(md5('deleted')::uuid, repeat('b', 64), 'google', 'deleted-row', now()), 'nor does a deleted account');

reset role;
update public.users set suspended_at = null where id = :'phone_id'::uuid;
set local role jeeker_system;
select is((select state from public.begin_account_erasure(repeat('2', 64), repeat('9', 64))), 'pending', 'account deletion starts');
reset role;
select is_empty($$ select 1 from public.auth_identities where subject = 'by-phone' $$, 'account deletion removes Google');

select * from finish();
rollback;

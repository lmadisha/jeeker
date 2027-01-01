begin;
select plan(45);
set local role jeeker_system;
select public.sign_in_by_email('owner@example.net') as owner_id, public.sign_in_by_phone('test:phone-only') as phone_id,
  public.sign_in_by_phone('test:bystander') as other_id \gset
select ok(public.create_account_session(:'owner_id'::uuid, repeat('1', 64)), 'a code session');
select ok(not public.create_provider_session(:'owner_id'::uuid, repeat('2', 64), 'google', 'g', now()), 'no Google session without Google');
select ok(not public.add_sign_in_provider(repeat('1', 64), 'google', 'g', now() + interval '1 second'), 'a session from before the answer adds nothing');
select ok(public.add_sign_in_provider(repeat('1', 64), 'google', 'g', now()), 'Google is added');
select ok(not public.create_provider_session(:'owner_id'::uuid, repeat('4', 64), 'google', 'g', now() - interval '1 second'), 'an answer from before that opens nothing');
select ok(public.create_provider_session(:'owner_id'::uuid, repeat('2', 64), 'google', 'g', now()), 'first Google session');
select ok(public.create_provider_session(:'owner_id'::uuid, repeat('3', 64), 'google', 'g', now()), 'second Google session');
select ok(not public.add_sign_in_provider(repeat('3', 64), 'google', 'g', now()), 'a session that Google opened adds nothing: only one of a code does');
select ok(not public.create_provider_session(:'owner_id'::uuid, repeat('4', 64), 'google', 'other', now()), 'not with another Google account');
select ok(not public.create_provider_session(:'phone_id'::uuid, repeat('4', 64), 'google', 'g', now()), 'not for another account');
select ok(public.create_account_session(:'phone_id'::uuid, repeat('5', 64)), 'somebody else signs in');
select ok(public.add_sign_in_provider(repeat('5', 64), 'google', 'h', now()), 'and adds Google');
select ok(public.create_provider_session(:'phone_id'::uuid, repeat('6', 64), 'google', 'h', now()), 'and comes in with it');
reset role;
select results_eq($$ select digest, provider from public.account_sessions order by 1 $$, $$ values (repeat('1',64), null), (repeat('2',64),'google'),
  (repeat('3',64),'google'), (repeat('5',64), null), (repeat('6',64),'google') $$, 'who opened each session');
select results_eq($$ select kind from public.email_outbox $$, $$ values ('google_added') $$, 'one email: the phone-only account has no address');

set local role jeeker_app;
select pg_temp.act_as(:'owner_id');
select is(public.current_user_sign_in_providers(), array['google'], 'the owner sees Google');
select pg_temp.act_as(:'other_id');
select is(public.current_user_sign_in_providers(), '{}'::text[], 'somebody else sees nothing');
select throws_ok($$ select public.remove_sign_in_provider(gen_random_uuid(), repeat('1', 64), 'google') $$, '42501', null, 'a request cannot remove');
select throws_ok($$ select public.create_provider_session(gen_random_uuid(), repeat('9', 64), 'google', 'g', now()) $$, '42501', null, 'nor open a session');
set local role jeeker_readonly;
select throws_ok($$ select public.current_user_sign_in_providers() $$, '42501', null, 'reporting cannot ask');

set local role jeeker_system;
select ok(public.create_account_session(:'other_id'::uuid, repeat('a', 64)), 'somebody without Google signs in');
select lives_ok(format($$ select public.remove_sign_in_provider(%L, repeat('0', 64), 'google') $$, :'other_id'), 'nothing to remove is fine');
-- Removed in a session that Google opened.
select lives_ok(format($$ select public.remove_sign_in_provider(%L, repeat('2', 64), 'google') $$, :'owner_id'), 'Google is removed');
select is(public.sign_in_by_provider('google', 'g'), null::uuid, 'it finds nobody now');
reset role;
select results_eq($$ select digest, created_at from public.account_sessions where user_id = (select id from public.users where email = 'owner@example.net') order by 1 $$,
  $$ values (repeat('1',64), '-infinity'::timestamptz), (repeat('2',64), '-infinity') $$, 'this session and the code session stay, the other Google session ends');
select results_eq($$ select digest from public.account_sessions where created_at = now() order by 1 $$, $$ values (repeat('5',64)), (repeat('6',64)), (repeat('a',64)) $$,
  'other accounts keep theirs, as fresh as they were, also where there was nothing to remove');
select results_eq($$ select kind, params, to_email from public.email_outbox order by kind $$, $$ values ('google_added', '{}'::jsonb, null::text), ('google_removed', '{}', null) $$, 'and one email about it');
set local role jeeker_system;
select ok(not public.add_sign_in_provider(repeat('1', 64), 'google', 'g', now()), 'no earlier session adds it again');
select ok(not public.add_sign_in_provider(repeat('2', 64), 'google', 'g', now()), 'this one neither');
select lives_ok(format($$ select public.remove_sign_in_provider(%L, repeat('2', 64), 'google') $$, :'owner_id'), 'removing it twice is fine');
select ok(public.create_account_session(:'owner_id'::uuid, repeat('7', 64)), 'a new code');
select ok(public.add_sign_in_provider(repeat('7', 64), 'google', 'g', now()), 'adds it again');
reset role;
select is((select count(*) from public.email_outbox), 3::bigint, 'with a new email');
select results_eq($$ select digest, created_at = '-infinity' from public.account_sessions where user_id = (select id from public.users where email = 'owner@example.net') order by 1 $$, $$ values (repeat('1',64), true), (repeat('2',64), true), (repeat('7',64), false) $$, 'only the new session is fresh');
-- Removed in a session that Google opened, and staff after that.
set local role jeeker_system;
select ok(public.add_sign_in_provider(repeat('a', 64), 'google', 'k', now()), 'one more account with Google');
select ok(public.create_provider_session(:'other_id'::uuid, repeat('b', 64), 'google', 'k', now()), 'comes in with it');
select lives_ok(format($$ select public.remove_sign_in_provider(%L, repeat('b', 64), 'google') $$, :'other_id'), 'and removes it there');
select lives_ok(format($$ select public.remove_sign_in_provider(%L, null, 'google') $$, :'phone_id'), 'a removal without a session');
select ok(public.create_account_session(:'phone_id'::uuid, repeat('c', 64)) and public.add_sign_in_provider(repeat('c', 64), 'google', 'h', now()), 'after which a new code adds it again');
reset role;
select is_empty($$ select 1 from public.account_sessions where digest = repeat('6', 64) $$, 'and no Google session is left from before');
update public.users set admin_level = 'support' where id = :'other_id'::uuid;
select results_eq($$ select digest from public.account_sessions where digest in (repeat('a', 64), repeat('b', 64)) $$, $$ values (repeat('a', 64)) $$, 'staff keep no session that Google opened');
-- Staff and deletion.
update public.users set admin_level = 'support' where id = :'owner_id'::uuid;
select results_eq($$ select kind, count(*) from public.email_outbox group by kind order by kind $$, $$ values ('google_added', 2::bigint), ('google_removed', 2) $$, 'becoming staff sends the email too');
update public.users set email = 'phone@example.net' where id = :'phone_id'::uuid;
update public.users set email_verified_at = now() where id = :'phone_id'::uuid;
set local role jeeker_system;
select is((select state from public.begin_account_erasure(repeat('5', 64), repeat('9', 64))), 'pending', 'account deletion starts');
reset role;
select is_empty($$ select 1 from public.auth_identities $$, 'no identity is left');
select results_eq($$ select kind from public.email_outbox where user_id = (select id from public.users where phone like 'erased:%') $$, $$ values ('account_deleted') $$, 'deletion sends its own email only');
select * from finish();
rollback;

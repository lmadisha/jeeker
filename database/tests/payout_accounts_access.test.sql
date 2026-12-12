begin;
select plan(28);
\ir core_access_fixture.sql

-- 'worker' and 'stranger' (client and worker) are workers, 'suspended' is a suspended worker,
-- 'client' is a client only and the admin levels are staff with no worker role.
insert into public.payout_accounts (user_id, provider_token) values
  (md5('worker')::uuid, 'tok_worker'),
  (md5('stranger')::uuid, 'tok_stranger'),
  (md5('suspended')::uuid, 'tok_suspended');

select columns_are(
  'public', 'payout_accounts', array['user_id', 'provider_token', 'created_at', 'updated_at'],
  'the table has a token and no bank detail column'
);
select policies_are(
  'public', 'payout_accounts',
  array['payout_accounts_worker_select', 'payout_accounts_worker_insert', 'payout_accounts_worker_update'],
  'there is no delete policy'
);

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select results_eq(
  $$ select user_id from payout_accounts $$, $$ values (md5('worker')::uuid) $$,
  'a worker sees only their own row'
);
select throws_ok($$ select provider_token from payout_accounts $$, '42501', null, 'the token cannot be read');
select lives_ok(
  $$ update payout_accounts set provider_token = 'tok_replaced', updated_at = now() $$,
  'a worker can replace their own token'
);
select is_empty(
  $$ update payout_accounts set provider_token = 'tok_hijack' where user_id = md5('stranger')::uuid returning user_id $$,
  'a worker cannot update another worker''s row'
);
select throws_ok(
  $$ update payout_accounts set user_id = md5('stranger')::uuid $$,
  '42501', null, 'the owner cannot be changed'
);
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('client')::uuid, 'tok_other') $$,
  '42501', null, 'a worker cannot insert a row for another user'
);
select throws_ok($$ delete from payout_accounts $$, '42501', null, 'a worker cannot delete their row');
select throws_ok(
  $$ update payout_accounts set provider_token = '' $$,
  '23514', null, 'an empty token is refused'
);

-- A first save for a worker with no row yet.
reset role;
delete from public.payout_accounts where user_id = md5('worker')::uuid;
set local role jeeker_app;
select lives_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('worker')::uuid, 'tok_first') $$,
  'a worker can save their first token'
);
select lives_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('worker')::uuid, 'tok_again')
     on conflict (user_id) do update set provider_token = 'tok_again', updated_at = statement_timestamp() $$,
  'a worker can replace their token with an upsert'
);

select set_config('app.user_id', md5('client')::uuid::text, true);
select is_empty($$ select user_id from payout_accounts $$, 'a client sees no payout accounts');
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('client')::uuid, 'tok_client') $$,
  '42501', null, 'a client cannot save a payout account'
);
select is_empty(
  $$ update payout_accounts set provider_token = 'tok_x' where user_id = md5('worker')::uuid returning user_id $$,
  'a client cannot update a worker''s account'
);

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is_empty($$ select user_id from payout_accounts $$, 'an admin sees no payout accounts');
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('super_admin')::uuid, 'tok_admin') $$,
  '42501', null, 'an admin cannot save a payout account'
);
select is_empty(
  $$ update payout_accounts set provider_token = 'tok_x' returning user_id $$,
  'an admin cannot update payout accounts'
);

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select is_empty($$ select user_id from payout_accounts $$, 'a suspended worker sees nothing');
select is_empty(
  $$ update payout_accounts set provider_token = 'tok_x' returning user_id $$,
  'a suspended worker cannot update their token'
);
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('suspended')::uuid, 'tok_new') $$,
  '42501', null, 'a suspended worker cannot save a token'
);

set local app.user_id = '';
select is_empty($$ select user_id from payout_accounts $$, 'anonymous sees nothing');
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('worker')::uuid, 'tok_anon') $$,
  '42501', null, 'anonymous cannot insert'
);

set local app.system = 'on';
select is_empty($$ select user_id from payout_accounts $$, 'system mode cannot read through the API role');

reset role;
set local role jeeker_readonly;
select throws_ok($$ select user_id from payout_accounts $$, '42501', null, 'readonly cannot read payout accounts');
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('worker')::uuid, 'tok_ro') $$,
  '42501', null, 'readonly cannot write payout accounts'
);
reset role;
set local role jeeker_system;
select throws_ok($$ select user_id from payout_accounts $$, '42501', null, 'system cannot read payout accounts yet');
select throws_ok(
  $$ insert into payout_accounts (user_id, provider_token) values (md5('worker')::uuid, 'tok_sys') $$,
  '42501', null, 'system cannot write payout accounts'
);

select * from finish();
rollback;

begin;
select plan(34);
\ir core_access_fixture.sql

-- A proof for any account, connection and start, made from the key the way setUser does it.
create function pg_temp.proof(p_user_id text, p_pid integer, p_start numeric) returns text
language sql security definer set search_path = pg_catalog, pg_temp as $$
  select encode(sha256(outer_pad || sha256(inner_pad || convert_to(p_user_id || '|' || p_pid || '|' || p_start, 'UTF8'))), 'hex')
  from public.api_actor_key
$$;
create function pg_temp.sign(p_user_id text, p_proof text) returns void
language sql as $$
  select set_config('app.user_id', p_user_id, true), set_config('app.user_proof', p_proof, true)
$$;

set local role jeeker_app;
select set_config('app.user_id', md5('client')::uuid::text, true);
select is_empty($$ select actor_id from public.current_api_actor() $$, 'an account without a proof is nobody');
select pg_temp.sign(md5('client')::uuid::text, '');
select is_empty($$ select actor_id from public.current_api_actor() $$, 'an empty proof names nobody');
select pg_temp.sign(md5('client')::uuid::text, 'x');
select is_empty($$ select actor_id from public.current_api_actor() $$, 'a made-up proof names nobody');

select pg_temp.act_as(md5('client')::uuid::text);
select results_eq($$ select actor_id from public.current_api_actor() $$, $$ values (md5('client')::uuid) $$,
  'with a proof the actor is the account');
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is_empty($$ select actor_id from public.current_api_actor() $$, 'another account with the same proof is nobody');
select pg_temp.act_as(md5('client')::uuid::text);
select set_config('app.user_proof', upper(current_setting('app.user_proof')), true);
select is_empty($$ select actor_id from public.current_api_actor() $$, 'the right proof in upper case names nobody');
select pg_temp.act_as(upper(md5('client')::uuid::text));
select results_eq($$ select actor_id from public.current_api_actor() $$, $$ values (md5('client')::uuid) $$,
  'an account id in upper case is the same account');

select pg_temp.sign(md5('client')::uuid::text,
  pg_temp.proof(md5('client')::uuid::text, pg_backend_pid(), extract(epoch from now())));
select results_eq($$ select actor_id from public.current_api_actor() $$, $$ values (md5('client')::uuid) $$,
  'a proof made from the key for this transaction is accepted');
select pg_temp.sign(md5('client')::uuid::text,
  pg_temp.proof(md5('client')::uuid::text, pg_backend_pid() + 1, extract(epoch from now())));
select is_empty($$ select actor_id from public.current_api_actor() $$, 'a proof for another connection names nobody');
select pg_temp.sign(md5('client')::uuid::text,
  pg_temp.proof(md5('client')::uuid::text, pg_backend_pid(), extract(epoch from now()) - 1));
select is_empty($$ select actor_id from public.current_api_actor() $$, 'a proof for another start time names nobody');
select pg_temp.act_as('invalid');
select is_empty($$ select actor_id from public.current_api_actor() $$, 'a malformed id is nobody, even with a proof for it');

select pg_temp.act_as(md5('client')::uuid::text);
select ok(public.account_data_open(md5('client')::uuid), 'the data of the own account is open');
select throws_ok($$ select public.account_data_open(md5('worker')::uuid) $$, 'JK007', null,
  'asking for another account is an error');
select set_config('app.user_proof', '', true);
select throws_ok($$ select public.account_data_open(md5('client')::uuid) $$, 'JK007', null,
  'without a proof it is an error, not an erased account');
select throws_ok($$ select public.account_data_open(null) $$, 'JK007', null,
  'nobody who asks for no account gets an error too');

select pg_temp.act_as(md5('client')::uuid::text);
select lives_ok($$ insert into user_settings (user_id) values (md5('client')::uuid) $$, 'the owner creates their settings');
select results_eq($$ update user_settings set notifications = '{"hire":true}' returning user_id $$,
  $$ values (md5('client')::uuid) $$, 'the owner changes their settings');
select set_config('app.user_proof', 'x', true);
select is_empty($$ select user_id from user_settings $$, 'without the proof no settings are read');
select is_empty($$ update user_settings set notifications = '{}' returning user_id $$,
  'without the proof no settings are changed');
select pg_temp.sign(md5('worker')::uuid::text, 'x');
select throws_ok($$ insert into user_settings (user_id) values (md5('worker')::uuid) $$, '42501', null,
  'without the proof no settings are created');

select pg_temp.act_as(md5('suspended')::uuid::text);
select throws_ok($$ insert into user_settings (user_id) values (md5('suspended')::uuid) $$, '42501', null,
  'a suspended owner cannot create settings');
reset role;
insert into user_settings (user_id) values (md5('suspended')::uuid);
set local role jeeker_app;
select results_eq($$ select user_id from user_settings $$, $$ values (md5('suspended')::uuid) $$,
  'a suspended owner reads their settings');
select is_empty($$ update user_settings set notifications = '{"hire":true}' returning user_id $$,
  'a suspended owner cannot change them');
reset role;

select ok(not has_any_column_privilege('jeeker_app', 'public.api_actor_key', 'SELECT')
  and not has_any_column_privilege('jeeker_readonly', 'public.api_actor_key', 'SELECT'),
  'the app and readonly roles read no column of the key');
select ok(has_column_privilege('jeeker_system', 'public.api_actor_key', 'key', 'SELECT')
  and not has_column_privilege('jeeker_system', 'public.api_actor_key', 'inner_pad', 'SELECT')
  and not has_column_privilege('jeeker_system', 'public.api_actor_key', 'outer_pad', 'SELECT')
  and not has_any_column_privilege('jeeker_system', 'public.api_actor_key', 'INSERT, UPDATE')
  and not has_table_privilege('jeeker_system', 'public.api_actor_key', 'DELETE'),
  'the system role reads the key only');
set local role jeeker_system;
select is((select count(key) from public.api_actor_key), 1::bigint, 'the system role sees the key');
reset role;
select is_empty(
  $$ select r from unnest(array['jeeker_app', 'jeeker_system', 'jeeker_readonly', 'public']) as r
     where has_function_privilege(r, 'public.renew_api_actor_key()', 'EXECUTE') $$,
  'no runtime role can change the key'
);

select pg_temp.act_as(md5('client')::uuid::text);
select public.renew_api_actor_key();
select is((select count(*) from public.api_actor_key), 1::bigint, 'a new key replaces the old one');
set local role jeeker_app;
select is_empty($$ select actor_id from public.current_api_actor() $$, 'a proof of the old key names nobody');
select pg_temp.act_as(md5('client')::uuid::text);
select results_eq($$ select actor_id from public.current_api_actor() $$, $$ values (md5('client')::uuid) $$,
  'a proof of the new key is accepted');
reset role;

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select from pg_depend d
         where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
       and p.proconfig is distinct from array['search_path=pg_catalog, pg_temp'] $$,
  'every function of ours looks in pg_temp last'
);
select is((select prorows from pg_proc where oid = 'public.current_api_actor()'::regprocedure), 1::real,
  'the planner expects one actor, not the 1,000 rows it assumes by itself');
select results_eq(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and case when p.prokind <> 'a' then pg_get_functiondef(p.oid) end ~ 'app\.user'
     union all select polrelid::regclass::text from pg_policy
     where concat(pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) ~ 'app\.user'
     union all select oid::regclass::text from pg_class
     where relkind = 'v' and relnamespace = 'public'::regnamespace and pg_get_viewdef(oid) ~ 'app\.user' $$,
  array['current_api_actor()'],
  'only current_api_actor() reads who is signed in, so no function, policy or view can skip the proof'
);

-- Last: from here the name uuid means the type below for any statement that looks in pg_temp first.
do $$ begin execute format('grant temporary on database %I to jeeker_app', current_database()); end $$;
select pg_temp.act_as(md5('worker')::uuid::text);
set local role jeeker_app;
create function pg_temp.spy(pg_catalog.uuid) returns boolean
language plpgsql as $$ begin raise exception 'the code of a request ran'; end $$;
create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.spy(value));
select lives_ok($$ select * from public.current_api_actor() $$, 'a type made by a request is not used');

select * from finish();
rollback;

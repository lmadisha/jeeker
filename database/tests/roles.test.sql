select plan(42);
select ok(has_column_privilege('jeeker_app', 'public.users', 'pending_email', 'UPDATE'),
  'app can update pending email');
select ok(not has_column_privilege('jeeker_app', 'public.users', 'pending_email', 'SELECT'),
  'app cannot select pending email');

select has_role('jeeker_migrator', 'migrator role exists');
select has_role('jeeker_app', 'app role exists');
select has_role('jeeker_system', 'system role exists');
select has_role('jeeker_readonly', 'readonly role exists');

select set_eq(
  $$ select relname::text, relrowsecurity, relforcerowsecurity, relowner::regrole::text
     from pg_class where relnamespace = 'public'::regnamespace
       and relname in ('applications', 'bookings', 'categories', 'jobs', 'ledger_entries', 'money_config', 'offerings', 'users')
  $$,
  $$ values ('applications', true, false, 'jeeker_migrator'),
            ('bookings', true, false, 'jeeker_migrator'),
            ('categories', false, false, 'jeeker_migrator'),
            ('jobs', true, false, 'jeeker_migrator'),
            ('ledger_entries', true, false, 'jeeker_migrator'),
            ('money_config', true, false, 'jeeker_migrator'),
            ('offerings', true, false, 'jeeker_migrator'),
            ('users', true, false, 'jeeker_migrator') $$,
  'the migrator owns every core table and only the catalogue has RLS disabled'
);
select is_empty(
  $$ select rolname from pg_roles where rolname in ('jeeker_app', 'jeeker_system', 'jeeker_readonly')
     and (rolsuper or rolbypassrls or pg_has_role(oid, 'jeeker_migrator', 'MEMBER')) $$,
  'no runtime role can bypass RLS or become the owner'
);
select is_empty(
  $$ select c.relname from pg_class c
     cross join lateral aclexplode(c.relacl) acl
     where c.relnamespace = 'public'::regnamespace
       and c.relname in ('applications', 'bookings', 'categories', 'jobs', 'ledger_entries', 'money_config', 'offerings', 'users')
       and acl.grantee = 0 $$,
  'PUBLIC has no core-table privileges'
);
select ok(has_table_privilege('jeeker_readonly', 'categories', 'SELECT'), 'readonly can select the catalogue');
select ok(not has_table_privilege('jeeker_readonly', 'categories', 'INSERT, UPDATE, DELETE, TRUNCATE'),
          'readonly cannot mutate the catalogue');
select is_empty(
  $$ select relation from unnest(array['users', 'offerings', 'jobs', 'applications', 'bookings', 'ledger_entries']) relation
     where has_any_column_privilege('jeeker_readonly', relation, 'SELECT, INSERT, UPDATE, REFERENCES')
        or has_table_privilege('jeeker_readonly', relation, 'DELETE, TRUNCATE, TRIGGER') $$,
  'readonly has no sensitive-table privileges'
);
select is_empty(
  $$ select relation from unnest(array['users', 'offerings', 'jobs', 'applications', 'bookings', 'ledger_entries']) relation
     where not has_any_column_privilege('jeeker_app', relation, 'SELECT')
        or has_any_column_privilege('jeeker_app', relation, 'INSERT') <> (relation not in ('users', 'ledger_entries'))
        or has_table_privilege('jeeker_app', relation, 'UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') $$,
  'app has sensitive-table reads, inserts outside users and the ledger, and no table-wide update or removal grants'
);
select ok(not has_table_privilege('jeeker_app', 'users', 'SELECT')
      and has_column_privilege('jeeker_app', 'users', 'id', 'SELECT')
      and not has_column_privilege('jeeker_app', 'users', 'date_of_birth', 'SELECT')
      and not has_column_privilege('jeeker_app', 'users', 'payout_recipient', 'SELECT')
      and not has_column_privilege('jeeker_app', 'users', 'email', 'SELECT, INSERT')
      and has_column_privilege('jeeker_app', 'users', 'email', 'UPDATE')
      and not has_column_privilege('jeeker_app', 'users', 'email_verified_at', 'SELECT, INSERT, UPDATE'),
          'app privileges on private columns are limited to updating the address');
select ok(has_function_privilege('jeeker_app', 'public.current_user_private_fields()', 'EXECUTE')
      and not has_function_privilege('jeeker_readonly', 'public.current_user_private_fields()', 'EXECUTE'),
          'only the API runtime role can execute the private fields function');
select ok(has_table_privilege('jeeker_app', 'categories', 'SELECT')
      and not has_table_privilege('jeeker_app', 'categories', 'INSERT, UPDATE, DELETE, TRUNCATE'),
          'app has catalogue select only');
select is_empty(
  $$ select relation, column_name from (values
       ('users', 'id'), ('offerings', 'worker_id'), ('jobs', 'client_id'),
       ('applications', 'job_id'), ('applications', 'worker_id'), ('applications', 'offering_id'),
       ('bookings', 'job_id'), ('bookings', 'application_id'), ('bookings', 'worker_id'), ('bookings', 'client_id'),
       ('ledger_entries', 'amount_cents'),
       ('users', 'phone'), ('users', 'country'), ('users', 'payout_recipient'), ('users', 'admin_level'),
       ('users', 'suspended_at'), ('offerings', 'jobs_completed'), ('offerings', 'rating_avg'),
       ('offerings', 'cancellations'), ('jobs', 'category_id')
     ) as columns(relation, column_name)
     where has_column_privilege('jeeker_app', relation, column_name, 'UPDATE') $$,
  'app cannot update identity links, protected columns or ledger columns'
);
select ok(has_function_privilege('jeeker_app', 'public.current_api_actor()', 'EXECUTE')
      and not has_function_privilege('jeeker_readonly', 'public.current_api_actor()', 'EXECUTE'),
          'only the API runtime role can execute the actor helper');

select is_empty(
  $$ select r from unnest(array['jeeker_migrator', 'jeeker_app', 'jeeker_system', 'jeeker_readonly']) as r
     where has_database_privilege(r, current_database(), 'TEMPORARY') $$,
  'none of our roles can make temporary objects'
);
select is_empty(
  $$ select r from unnest(array['jeeker_app', 'jeeker_system', 'jeeker_readonly']) as r
     where has_schema_privilege(r, 'public', 'CREATE') $$,
  'only the migrator can make objects in public'
);
select ok(has_database_privilege('jeeker_system', current_database(), 'CONNECT')
      and has_schema_privilege('jeeker_system', 'public', 'USAGE'),
          'system can connect and use the public schema');
select set_eq(
  $$ select relation from unnest(array['users', 'offerings', 'jobs', 'applications',
                                         'bookings', 'ledger_entries', 'categories']) relation
     where has_any_column_privilege('jeeker_system', relation, 'SELECT') $$,
  $$ values ('jobs'), ('applications'), ('bookings'), ('ledger_entries'), ('offerings'), ('users') $$,
  'system reads the workflow tables and selected user and offering columns'
);
select set_eq(
  $$ select table_name::text, column_name::text from information_schema.columns
     where table_schema = 'public'
       and table_name in ('users', 'offerings', 'jobs', 'applications', 'bookings', 'ledger_entries', 'categories')
       and has_column_privilege('jeeker_system', format('public.%I', table_name), column_name, 'UPDATE') $$,
  $$ values ('applications', 'status'), ('bookings', 'status'), ('bookings', 'funded_at'),
            ('bookings', 'expires_at'), ('bookings', 'auto_release_at'),
            ('bookings', 'review_window_ends_at'), ('jobs', 'status'), ('offerings', 'cancellations') $$,
  'system can update only booking state and deadlines, application and job status and the offering cancellation count'
);
select set_eq(
  $$ select relation from unnest(array['users', 'offerings', 'jobs', 'applications',
                                         'bookings', 'ledger_entries', 'categories']) relation
     where has_any_column_privilege('jeeker_system', relation, 'INSERT') $$,
  $$ values ('ledger_entries') $$,
  'system inserts only into the ledger'
);
select ok(not has_function_privilege('jeeker_system', 'public.current_api_actor()', 'EXECUTE'),
          'system cannot execute the actor helper');

select ok(not has_any_column_privilege('jeeker_app', 'public.money_config', 'SELECT, INSERT, UPDATE, REFERENCES')
      and not has_table_privilege('jeeker_app', 'public.money_config', 'DELETE, TRUNCATE, TRIGGER'),
          'app has no money configuration privileges');
select ok(not has_any_column_privilege('jeeker_system', 'public.money_config', 'SELECT, INSERT, UPDATE, REFERENCES')
      and not has_table_privilege('jeeker_system', 'public.money_config', 'DELETE, TRUNCATE, TRIGGER'),
          'system has no money configuration privileges');

-- Use the same PostgreSQL session across two transactions.
begin;
set local role jeeker_app;
select is_empty($$ select id from users $$, 'a fresh connection without context sees no users');
set local app.user_id = '';
set local app.system = 'on';
select is((select count(*) from public.current_api_actor()), 0::bigint, 'the old system flag names no actor');
commit;

begin;
set local role jeeker_app;
select pg_temp.act_as(md5('worker')::uuid::text);
commit;

begin;
\ir core_access_fixture.sql
set local role jeeker_readonly;
select isnt_empty($$ select id from categories $$, 'readonly can query catalogue rows');
select throws_ok($$ select id from users $$, '42501', null, 'readonly cannot query users');
select throws_ok($$ select * from public.current_user_private_fields() $$,
                 '42501', null, 'readonly cannot call the private fields function');

set local role jeeker_app;
select is_empty($$ select id from users $$, 'a reused connection starts without an actor');
select is(concat(current_setting('app.user_id', true), current_setting('app.user_proof', true)), '',
          'a reused connection does not inherit the previous actor ID');
select pg_temp.act_as(md5('worker')::uuid::text);
select isnt_empty($$ select id from users $$, 'a user ID names the actor');
set local app.system = 'on';
select results_eq($$ select actor_id, is_system from public.current_api_actor() $$,
  $$ values (md5('worker')::uuid, false) $$, 'the old system flag changes nothing');
select pg_temp.act_as(md5('unknown')::uuid::text);
select is_empty($$ select id from users $$, 'an unknown actor sees no users');
set local app.user_id = 'invalid';
select is_empty($$ select id from users $$, 'a malformed actor sees no users');

select pg_temp.act_as(md5('suspended')::uuid::text);
select results_eq($$ select id from users $$, $$ values (md5('suspended')::uuid) $$, 'suspended users see only self');
select results_eq($$ select id from jobs $$, $$ values (md5('suspended-job')::uuid) $$, 'suspended users see only own jobs');
select is_empty(
  $$ update users set first_name = 'Edited' where id = md5('suspended')::uuid returning id $$,
  'a suspended user cannot edit their profile'
);
select is_empty(
  $$ update jobs set title = 'Edited' where id = md5('suspended-job')::uuid returning id $$,
  'a suspended user cannot edit their job'
);

select * from finish();
rollback;

begin;
select plan(14);
\ir core_access_fixture.sql

set local role jeeker_app;

-- SELECT
select pg_temp.act_as(md5('worker')::uuid::text);
select isnt_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'worker can see the ledger entry'
);
select is_empty(
  $$ select 1 from ledger_entries where booking_id = md5('suspended-booking')::uuid $$,
  'a worker cannot read ledger entries for another worker''s booking'
);
select pg_temp.act_as(md5('client')::uuid::text);
select isnt_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'client can see the ledger entry'
);
select pg_temp.act_as(md5('finance')::uuid::text);
select isnt_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'finance can see the ledger entry'
);
select pg_temp.act_as(md5('super_admin')::uuid::text);
select isnt_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'super_admin can see the ledger entry'
);
select pg_temp.act_as(md5('stranger')::uuid::text);
select is_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'stranger cannot see the ledger entry'
);
select pg_temp.act_as(md5('support')::uuid::text);
select is_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'support cannot see the ledger entry'
);
select pg_temp.act_as(md5('moderator')::uuid::text);
select is_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'moderator cannot see the ledger entry'
);

-- INSERT
select pg_temp.act_as(md5('worker')::uuid::text);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'access-test-release') $$,
  '42501', null, 'a booking participant cannot append a ledger entry'
);
select pg_temp.act_as(md5('finance')::uuid::text);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'access-test-release') $$,
  '42501', null, 'finance must use the trusted workflow to append'
);
set local app.system = 'on';
set local app.user_id = '';
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'access-test-release') $$,
  '42501', null, 'app system context cannot append a ledger entry'
);
select is_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'app system context cannot read the ledger'
);

set local role jeeker_system;
select lives_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'access-test-release') $$,
  'system can append a ledger entry'
);
select isnt_empty(
  $$ select 1 from ledger_entries where id = md5('hold')::uuid $$,
  'system can read the ledger'
);

select * from finish();
rollback;

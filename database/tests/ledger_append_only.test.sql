begin;
select plan(10);
\ir core_access_fixture.sql

set local role jeeker_app;
set local app.system = 'on';
set local app.user_id = '';
select throws_ok(
  $$ update ledger_entries set amount_cents = 1 where id = md5('hold')::uuid $$,
  '42501', null, 'app update is refused'
);
select throws_ok(
  $$ delete from ledger_entries where id = md5('hold')::uuid $$,
  '42501', null, 'app delete is refused'
);
select throws_ok(
  $$ truncate ledger_entries $$,
  '42501', null, 'app truncate is refused'
);

set local role jeeker_migrator;
select throws_ok(
  $$ update ledger_entries set amount_cents = 1 where id = md5('hold')::uuid $$,
  '55000', null, 'owner update is refused'
);
select throws_ok(
  $$ delete from ledger_entries where id = md5('hold')::uuid $$,
  '55000', null, 'owner delete is refused'
);
select throws_ok(
  $$ truncate ledger_entries $$,
  '55000', null, 'owner truncate is refused'
);
select results_eq(
  $$ select amount_cents from ledger_entries where id = md5('hold')::uuid $$,
  $$ values (11500::bigint) $$, 'the original entry survives intact'
);

set local role jeeker_system;
select lives_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'fixture-release') $$,
  'system can still append a new entry'
);
select is_empty(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'fixture-release')
     on conflict (provider_event_id) do nothing returning id $$,
  'replaying the provider event does not append a duplicate'
);
select results_eq(
  $$ select count(*) from ledger_entries where booking_id = md5('funded-job-booking')::uuid $$,
  $$ values (2::bigint) $$, 'both ledger entries remain'
);

select * from finish();
rollback;

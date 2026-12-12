begin;
select no_plan();
\ir core_access_fixture.sql

insert into public.users (id, phone, admin_level, suspended_at)
values (md5('reconciliation-suspended')::uuid, 'test:reconciliation-suspended', 'finance', now());

set local role jeeker_system;
select lives_ok($$
  insert into public.reconciliation_runs (id, period_from, period_to, started_at, finished_at, status, checked_count, difference_count)
  values (md5('reconciliation-run')::uuid, '2098-12-11', '2098-12-12', now(), now(), 'differences', 1, 1)
$$, 'system can insert reconciliation runs');
select lives_ok($$
  insert into public.reconciliation_differences (id, run_id, kind, reference, ledger_cents, provider_cents, currency)
  values (md5('reconciliation-difference')::uuid, md5('reconciliation-run')::uuid, 'amount_mismatch', 'booking-fixture', 1000, 900, 'ZAR')
$$, 'system can insert reconciliation differences');
select is((select count(*) from public.reconciliation_runs where id = md5('reconciliation-run')::uuid), 1::bigint, 'system reads runs');
select is((select count(*) from public.reconciliation_differences where id = md5('reconciliation-difference')::uuid), 1::bigint, 'system reads differences');
select lives_ok($$
  update public.reconciliation_runs set checked_count = 2 where id = md5('reconciliation-run')::uuid
$$, 'system can replace the run summary');
select throws_ok($$ update public.reconciliation_differences set provider_cents = 950 $$, '42501', null, 'system replaces details through delete and insert');

select throws_ok($$
  insert into public.reconciliation_runs (period_from, period_to, started_at, finished_at, status, checked_count, difference_count)
  values ('2098-12-11', '2098-12-12', now(), now(), 'ok', 0, 0)
$$, '23505', null, 'a second run for the same period is rejected');
select throws_ok($$
  insert into public.reconciliation_runs (period_from, period_to, started_at, finished_at, status, checked_count, difference_count)
  values ('2098-12-13', '2098-12-14', now(), now(), 'ok', 1, 1)
$$, '23514', null, 'a run needs differences exactly when its status says so');
select throws_ok($$
  insert into public.reconciliation_differences (run_id, kind, reference, ledger_cents, provider_cents, currency)
  values (md5('reconciliation-run')::uuid, 'amount_mismatch', 'booking-fixture', 1000, 900, 'ZAR')
$$, '23505', null, 'the same difference twice in one run is rejected');
select throws_ok($$
  insert into public.reconciliation_differences (run_id, kind, reference, ledger_cents, provider_cents, currency)
  values (md5('reconciliation-run')::uuid, 'missing_in_ledger', 'booking-two', 500, 500, 'ZAR')
$$, '23514', null, 'missing_in_ledger cannot carry a ledger amount');
select throws_ok($$
  insert into public.reconciliation_differences (run_id, kind, reference, ledger_cents, provider_cents, currency)
  values (md5('reconciliation-run')::uuid, 'amount_mismatch', 'booking-three', 700, 700, 'ZAR')
$$, '23514', null, 'amount_mismatch needs different amounts');
select throws_ok($$
  insert into public.reconciliation_differences (run_id, kind, reference, ledger_cents, provider_cents, currency)
  values (md5('reconciliation-run')::uuid, 'amount_mismatch', 'booking-four', 700, 800, 'zar')
$$, '23514', null, 'currency must be a three-letter upper-case code');

reset role;
set local role jeeker_readonly;
select throws_ok('select * from public.reconciliation_runs', '42501', null, 'readonly cannot read runs');
select throws_ok('select * from public.reconciliation_differences', '42501', null, 'readonly cannot read differences');
reset role;
set local role jeeker_app;
set local app.system = 'off';

select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select checked_count from public.reconciliation_runs where id = md5('reconciliation-run')::uuid), 2, 'finance sees the run');
select is((select provider_cents from public.reconciliation_differences where id = md5('reconciliation-difference')::uuid), 900::bigint, 'finance sees the difference');
select throws_ok($$ insert into public.reconciliation_runs default values $$, '42501', null, 'finance cannot insert runs');
select throws_ok($$ update public.reconciliation_runs set checked_count = 0 $$, '42501', null, 'finance cannot update runs');
select throws_ok($$ delete from public.reconciliation_runs $$, '42501', null, 'finance cannot delete runs');
select throws_ok($$ insert into public.reconciliation_differences default values $$, '42501', null, 'finance cannot insert differences');
select throws_ok($$ update public.reconciliation_differences set provider_cents = 100 $$, '42501', null, 'finance cannot update differences');
select throws_ok($$ delete from public.reconciliation_differences $$, '42501', null, 'finance cannot delete differences');

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select isnt_empty($$ select id from public.reconciliation_runs $$, 'super admins can read runs');
select isnt_empty($$ select id from public.reconciliation_differences $$, 'super admins can read differences');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is_empty($$ select id from public.reconciliation_runs $$, 'moderators cannot read runs');
select is_empty($$ select id from public.reconciliation_differences $$, 'moderators cannot read differences');
select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty($$ select id from public.reconciliation_runs $$, 'support cannot read runs');
select is_empty($$ select id from public.reconciliation_differences $$, 'support cannot read differences');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is_empty($$ select id from public.reconciliation_runs $$, 'customers cannot read runs');
select is_empty($$ select id from public.reconciliation_differences $$, 'customers cannot read differences');
select set_config('app.user_id', md5('reconciliation-suspended')::uuid::text, true);
select is_empty($$ select id from public.reconciliation_runs $$, 'suspended finance cannot read runs');
select is_empty($$ select id from public.reconciliation_differences $$, 'suspended finance cannot read differences');
select set_config('app.user_id', '', true);
select set_config('app.system', 'on', true);
select is_empty($$ select id from public.reconciliation_runs $$, 'app pool system flag cannot read runs');
select is_empty($$ select id from public.reconciliation_differences $$, 'app pool system flag cannot read differences');

reset role;
set local role jeeker_system;
select lives_ok($$ delete from public.reconciliation_differences where id = md5('reconciliation-difference')::uuid $$, 'system can delete prior differences');
select throws_ok($$ delete from public.reconciliation_runs $$, '42501', null, 'system keeps the run and updates its summary');
select is_empty($$ select id from public.reconciliation_differences where id = md5('reconciliation-difference')::uuid $$, 'difference was deleted');

select * from finish();
rollback;

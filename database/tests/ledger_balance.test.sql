begin;
select plan(7);
\ir core_access_fixture.sql

set local role jeeker_system;
set local app.user_id = '';
set local app.system = 'off';

select results_eq(
  $$ select status::text, sum(l.amount_cents) filter (where l.type = 'hold') = b.price_cents + b.fee_cents,
            bool_and(l.currency = b.currency)
       from bookings b join ledger_entries l on l.booking_id = b.id
      where b.id = md5('funded-job-booking')::uuid
      group by b.id $$,
  $$ values ('funded'::text, true, true) $$,
  'the ledger for a funded booking adds up to the amount paid in the booking currency'
);

select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'hold', 11500, 'ZAR', 'balance-other-hold') $$,
  '23505', null, 'system cannot append a second hold'
);
select lives_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency)
     values (md5('funded-job-booking')::uuid, 'release', 9000, 'ZAR'),
            (md5('funded-job-booking')::uuid, 'fee', 1500, 'ZAR') $$,
  'system can append the first release and fee'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency)
     values (md5('funded-job-booking')::uuid, 'release', 1, 'ZAR') $$,
  '23505', null, 'system cannot append a second release'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency)
     values (md5('funded-job-booking')::uuid, 'fee', 1, 'ZAR') $$,
  '23505', null, 'system cannot append a second fee'
);
select lives_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency)
     values (md5('funded-job-booking')::uuid, 'refund', 500, 'ZAR'),
            (md5('funded-job-booking')::uuid, 'refund', 500, 'ZAR') $$,
  'system can append two refunds'
);
select results_eq(
  $$ select count(*) from ledger_entries where booking_id = md5('funded-job-booking')::uuid and type = 'refund' $$,
  $$ values (2::bigint) $$, 'both refunds remain in the ledger'
);

select * from finish();
rollback;

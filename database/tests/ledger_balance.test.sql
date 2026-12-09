begin;
select plan(10);
\ir core_access_fixture.sql

set local role jeeker_system;
set local app.user_id = '';
set local app.system = 'off';

select throws_ok(
  format(
    'insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5(''disputed-job-booking'')::uuid, %L, 1, ''ZAR'', %L)', entry_type, 'no-hold-' || entry_type
  ),
  '23514', 'ledger outflows require a hold for the booking', entry_type || ' requires a hold on the same booking'
)
from unnest(array['release', 'fee', 'refund']) entry_type;

select results_eq(
  $$ select status::text, sum(l.amount_cents) filter (where l.type = 'hold') = b.price_cents + b.fee_cents,
            bool_and(l.currency = b.currency)
       from bookings b join ledger_entries l on l.booking_id = b.id
      where b.id = md5('funded-job-booking')::uuid
      group by b.id $$,
  $$ values ('funded'::text, true, true) $$,
  'the ledger for a funded booking adds up to the amount paid in the booking currency'
);

select lives_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 9000, 'ZAR', 'balance-release'),
            (md5('funded-job-booking')::uuid, 'fee', 1500, 'ZAR', 'balance-fee') $$,
  'system can append the first release and fee'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'release', 1, 'ZAR', 'balance-second-release') $$,
  '23505', null, 'system cannot append a second release'
);
select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'fee', 1, 'ZAR', 'balance-second-fee') $$,
  '23505', null, 'system cannot append a second fee'
);
select lives_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'refund', 500, 'ZAR', 'balance-refund-1'),
            (md5('funded-job-booking')::uuid, 'refund', 500, 'ZAR', 'balance-refund-2') $$,
  'system can append two refunds that bring total outflows exactly to the hold'
);
select results_eq(
  $$ select count(*) from ledger_entries where booking_id = md5('funded-job-booking')::uuid and type = 'refund' $$,
  $$ values (2::bigint) $$, 'both refunds remain in the ledger'
);

select throws_ok(
  $$ insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
     values (md5('funded-job-booking')::uuid, 'refund', 1, 'ZAR', 'balance-excess-refund') $$,
  '23514', 'ledger outflows cannot exceed the booking hold', 'system cannot append another refund after exhausting the hold'
);

select * from finish();
rollback;

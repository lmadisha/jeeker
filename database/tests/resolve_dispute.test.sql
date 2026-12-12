begin;
select plan(24);
\ir core_access_fixture.sql

insert into disputes (id, booking_id, raised_by, reason)
select md5(label)::uuid, md5(booking)::uuid, md5('client')::uuid, 'Work needs review'
from (values ('release-case','funded-job-booking'), ('refund-case','cancel-job-booking'),
  ('split-case','suspended-booking')) cases(label, booking);

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('release-case')::uuid, 'release', null) $$,
  '42501', null, 'moderator cannot settle');
select throws_ok($$ select public.read_admin_disputes(md5('release-case')::uuid) $$,
  '42501', null, 'moderator cannot review private detail');
select throws_ok($$ select public.read_admin_disputes(null) $$,
  '42501', null, 'moderator cannot read the queue');
reset role;

update users set is_client = false, admin_level = 'finance' where id = md5('client')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('release-case')::uuid, 'release', null) $$,
  '42501', null, 'staff cannot settle their own booking');
select throws_ok($$ select public.read_admin_disputes(md5('release-case')::uuid) $$,
  '42501', null, 'staff cannot review their own booking');
select is_empty($$ select id from public.read_admin_disputes(null)
  where id in (md5('release-case')::uuid, md5('refund-case')::uuid, md5('split-case')::uuid) $$,
  'the queue omits the actor’s own bookings');

select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 10000) $$,
  'JK003', null, 'split must pay less than the price');
select throws_ok($$ select public.resolve_dispute(md5('release-case')::uuid, 'refund', 5) $$,
  'JK003', null, 'a refund decision takes no amount');
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 0) $$,
  'JK003', null, 'a split of 0 is refused');
select throws_ok($$ select public.resolve_dispute(md5('missing')::uuid, 'release', null) $$,
  'P0002', null, 'an unknown dispute is refused');
select lives_ok($$ select public.resolve_dispute(md5('release-case')::uuid, 'release', null) $$, 'release settles');
select lives_ok($$ select public.resolve_dispute(md5('refund-case')::uuid, 'refund', null) $$, 'refund settles');
select lives_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$, 'split settles');
select lives_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$, 'exact retry succeeds');
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3502) $$,
  'JK004', null, 'same decider cannot change the amount');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$,
  'JK004', null, 'second decider cannot resolve');
select ok(not has_function_privilege('jeeker_system', 'public.resolve_dispute(uuid,public.dispute_decision,bigint)', 'execute'),
  'system role has no execute grant');

select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$,
  '42501', null, 'support staff cannot settle');
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$,
  '42501', null, 'a party cannot settle');
select set_config('app.user_id', '', true);
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$,
  '42501', null, 'no actor cannot settle');
reset role;
update users set suspended_at = now() where id = md5('finance')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok($$ select public.resolve_dispute(md5('split-case')::uuid, 'split', 3501) $$,
  '42501', null, 'suspended finance staff cannot settle');

reset role;
select results_eq($$
  select d.decision::text, b.status::text, d.client_refund_cents, d.worker_payout_cents,
    sum(case when l.type = 'hold' then l.amount_cents else -l.amount_cents end)::bigint
  from disputes d join bookings b on b.id = d.booking_id join ledger_entries l on l.booking_id = b.id
  where d.id in (md5('release-case')::uuid, md5('refund-case')::uuid, md5('split-case')::uuid)
  group by d.id, b.id order by d.decision::text
$$, $$ values ('refund', 'refunded', 11500::bigint, 0::bigint, 0::bigint),
  ('release', 'completed', 0::bigint, 10000::bigint, 0::bigint),
  ('split', 'refunded', 6499::bigint, 3501::bigint, 0::bigint) $$, 'all three outcomes balance');
select is((select count(*) from audit_log where action = 'dispute.resolve' and actor_id = md5('finance')::uuid),
  3::bigint, 'one audit row per successful decision');
select ok(
  (select count(*) from payouts where booking_id in (md5('funded-job-booking')::uuid, md5('suspended-booking')::uuid)
    and status = 'pending') = 2
  and (select count(*) from booking_refunds where booking_id in (md5('cancel-job-booking')::uuid, md5('suspended-booking')::uuid)
    and status = 'pending') = 2, 'queues the two positive payouts and two positive refunds');

select * from finish();
rollback;

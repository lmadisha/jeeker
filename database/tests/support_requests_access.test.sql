begin;
select plan(37);
\ir core_access_fixture.sql

update users set suspended_at = now() where id = md5('finance')::uuid;
set local role jeeker_app;
select set_config('app.system', 'off', true);
select set_config('app.user_id', md5('client')::uuid::text, true);

select lives_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('client')::uuid, 'account', 'I cannot sign in', 'k1')$$, 'a user can send a request');
select lives_ok($$insert into support_requests (user_id, category, message, booking_id, request_key)
  values (md5('client')::uuid, 'booking', 'About my booking', md5('funded-job-booking')::uuid, 'k2')$$,
  'a user can attach their own booking');
select is((select count(*) from support_requests), 2::bigint, 'the sender sees their own requests');
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('worker')::uuid, 'other', 'As someone else', 'k3')$$, '42501', null, 'cannot send as another user');
select throws_ok($$insert into support_requests (user_id, category, message, booking_id, request_key)
  values (md5('stranger')::uuid, 'booking', 'Not my booking', md5('funded-job-booking')::uuid, 'k4')$$,
  '42501', null, 'cannot attach a booking the sender is not part of');
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('client')::uuid, 'account', 'Again', 'k1')$$, '23505', null, 'a retry key is unique per user');
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('client')::uuid, 'billing', 'Bad category', 'k5')$$, '23514', null, 'category must be one of the list');
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('client')::uuid, 'other', '   ', 'k6')$$, '23514', null, 'a blank message is rejected');
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('client')::uuid, 'other', repeat('x', 2001), 'k7')$$, '23514', null, 'the message has a 2000-character maximum');
select throws_ok($$insert into support_requests (user_id, category, message, request_key, status)
  values (md5('client')::uuid, 'other', 'Closed on arrival', 'k8', 'closed')$$, '42501', null, 'app inserts cannot set status');
select throws_ok($$update support_requests set status = 'closed'$$, '42501', null, 'app cannot update requests');
select throws_ok($$delete from support_requests$$, '42501', null, 'app cannot delete requests');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select is((select count(*) from support_requests), 0::bigint, 'another user cannot read someone else’s requests');
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('suspended')::uuid, 'other', 'Suspended', 'k9')$$, '42501', null, 'a suspended user cannot insert');
select set_config('app.user_id', '', true);
select is((select count(*) from support_requests), 0::bigint, 'a missing actor reads nothing');
select throws_ok($$insert into support_requests (user_id, category, message, request_key)
  values (md5('client')::uuid, 'other', 'No actor', 'k10')$$, '42501', null, 'a missing actor cannot insert');

select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select count(*) from support_requests), 0::bigint, 'a suspended finance admin reads nothing');
select throws_ok($$select public.close_support_request(md5('none')::uuid, 'c0')$$, '42501', null, 'finance cannot close');
reset role;
update users set suspended_at = null where id = md5('finance')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select count(*) from support_requests), 0::bigint, 'active finance admin cannot read requests');
select throws_ok($$select public.close_support_request(md5('none')::uuid, 'c0')$$, '42501', null,
  'finance admin cannot close');

select set_config('app.user_id', md5('support')::uuid::text, true);
select is((select count(*) from support_requests), 2::bigint, 'active support admin reads all requests');
select is((select (item).status::text from public.close_support_request((select id from support_requests where request_key = 'k1'), 'c1')),
  'closed', 'support can close a request');
select is((select replayed from public.close_support_request((select id from support_requests where request_key = 'k1'), 'c1')),
  true, 'closing with the same key replays');
select throws_ok($$select public.close_support_request((select id from support_requests where request_key = 'k2'), 'c1')$$,
  '23505', null, 'a close key cannot be reused for another request');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is((select count(*) from support_requests), 2::bigint, 'active moderator reads all requests');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from support_requests where status = 'closed'), 1::bigint, 'active super admin reads all requests');
select throws_ok($$update support_requests set status = 'open'$$, '42501', null, 'staff cannot reopen directly');

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$select public.close_support_request((select id from support_requests where request_key = 'k2'), 'c2')$$,
  '42501', null, 'an ordinary user cannot close requests');

reset role;
insert into support_requests (user_id, category, message, request_key) values
  (md5('client')::uuid, 'other', 'm11', 'k11'), (md5('client')::uuid, 'other', 'm12', 'k12'),
  (md5('support')::uuid, 'other', 'own', 'k13');
set local role jeeker_app;
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is((select (item).status::text from public.close_support_request((select id from support_requests where request_key = 'k11'), 'm1')),
  'closed', 'moderator can close a request');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select (item).status::text from public.close_support_request((select id from support_requests where request_key = 'k12'), 's1')),
  'closed', 'super admin can close a request');
select set_config('app.user_id', md5('support')::uuid::text, true);
select is((select replayed from public.close_support_request((select id from support_requests where request_key = 'k1'), 'c9')),
  false, 'closing a closed request with another key returns the closed row, not a replay');
select throws_ok($$select public.close_support_request(md5('none')::uuid, 'c10')$$, 'P0002', null, 'closing an unknown id raises not found');
select throws_ok($$select public.close_support_request((select id from support_requests where request_key = 'k13'), 'c11')$$,
  '42501', null, 'staff cannot close their own request');
reset role;
select throws_ok($$update support_requests set status = 'closed', closed_at = now(), closed_by = user_id, close_key = 'x'
  where request_key = 'k13'$$, '23514', null, 'closed_by must differ from the sender');
select is((select count(*) from audit_log where action = 'support_request.close' and target_id = (select id from support_requests where request_key = 'k1')),
  1::bigint, 'closing writes one audit row, and replays or other keys add none');
select is((select count(*) from audit_log where action = 'support_request.close' and target_id = (select id from support_requests where request_key = 'k11')),
  1::bigint, 'a moderator close writes one audit row');
select is((select count(*) from audit_log where action = 'support_request.close' and target_id = (select id from support_requests where request_key = 'k13')),
  0::bigint, 'a refused close writes no audit row');

select * from finish();
rollback;

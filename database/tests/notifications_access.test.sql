begin;
select plan(35);
\ir core_access_fixture.sql

-- One seeded row each: worker, stranger, suspended.
insert into notifications (user_id, kind, path) values
  (md5('worker')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid),
  (md5('stranger')::uuid, 'application', '/jobs/' || md5('other-job')::uuid || '/applicants'),
  (md5('suspended')::uuid, 'payment', '/bookings/' || md5('suspended-booking')::uuid);
update applications set status = 'rejected' where id = md5('refunded-job-application')::uuid;
update applications set status = 'withdrawn' where id = md5('cancel-job-application')::uuid;

-- Table checks, as the owner (policies do not apply).
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values (md5('client')::uuid, 'message', 'https://example.com') $$,
  '23514', null, 'a path outside the three app routes is refused'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values (md5('client')::uuid, 'hire', '/chats/' || md5('open-job-application')::uuid) $$,
  '23514', null, 'a kind and a path that disagree are refused'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params) values
     (md5('client')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid, '[]') $$,
  '23514', null, 'params must be a small object'
);

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select results_eq($$ select user_id from notifications $$, $$ values (md5('worker')::uuid) $$, 'a user sees only their own notifications');
select lives_ok(
  $$ insert into notifications (user_id, kind, path, params) values
     (md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid, '{"job_title":"Open job"}') $$,
  'a party can notify the other party of an open thread'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) $$,
  '23505', null, 'a second unread chat notification for the same thread is refused'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) on conflict do nothing $$,
  'the duplicate is skipped when the insert says do nothing'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'application', '/jobs/' || md5('open-job')::uuid || '/applicants') $$,
  'the applicant can tell the job client about their application'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('suspended')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) $$,
  '42501', null, 'a user cannot notify someone outside the thread'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('worker')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) $$,
  '42501', null, 'a user cannot notify themselves'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('other-job-application')::uuid) $$,
  '42501', null, 'the path must name a thread the actor is in'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'application', '/chats/' || md5('open-job-application')::uuid) $$,
  '42501', null, 'a kind that does not match the path is refused'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid) $$,
  '42501', null, 'the worker cannot send a hire notice'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('refunded-job-application')::uuid) $$,
  '42501', null, 'a rejected thread cannot be notified'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('cancel-job-application')::uuid) $$,
  '42501', null, 'a withdrawn thread cannot be notified'
);
select isnt_empty($$ update notifications set read_at = now() returning id $$, 'a user can mark their own notification read');
select throws_ok($$ update notifications set path = '/bookings/' || md5('x')::uuid $$, '42501', null, 'only read_at can be updated');
select is_empty(
  $$ update notifications set read_at = now() where user_id = md5('stranger')::uuid returning id $$,
  'a user cannot mark another user''s notification read'
);
select throws_ok($$ delete from notifications $$, '42501', null, 'a user cannot delete notifications');

select set_config('app.user_id', md5('client')::uuid::text, true);
select results_eq(
  $$ select distinct user_id from notifications $$, $$ values (md5('client')::uuid) $$,
  'the notified user sees what was written for them and nothing of others'
);
select isnt_empty($$ update notifications set read_at = now() where kind = 'message' returning id $$, 'the recipient can mark it read');
select lives_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('worker')::uuid, 'hire', '/bookings/' || md5('funded-job-booking')::uuid) $$,
  'the client can tell the worker about a booking for their application'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('worker')::uuid, 'payment', '/bookings/' || md5('funded-job-booking')::uuid) $$,
  '42501', null, 'a payment notice is never written by the API role'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('worker')::uuid, 'application', '/jobs/' || md5('open-job')::uuid || '/applicants') $$,
  '42501', null, 'the client cannot send an application notice'
);

select set_config('app.user_id', md5('worker')::uuid::text, true);
select lives_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) $$,
  'a new chat notification is allowed once the earlier one is read'
);

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select results_eq($$ select user_id from notifications $$, $$ values (md5('suspended')::uuid) $$, 'a suspended user reads only their own notification');
select is_empty($$ update notifications set read_at = now() returning id $$, 'a suspended user cannot mark notifications read');
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('suspended-application')::uuid) $$,
  '42501', null, 'a suspended actor cannot write notifications'
);

set local app.user_id = '';
select is_empty($$ select id from notifications $$, 'anonymous sees no notifications');
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) $$,
  '42501', null, 'anonymous cannot write notifications'
);
select is_empty($$ update notifications set read_at = now() returning id $$, 'anonymous cannot mark notifications read');

set local app.system = 'on';
select is_empty($$ select id from notifications $$, 'the API system context cannot read notifications');
select throws_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid) $$,
  '42501', null, 'the API system context cannot write notifications'
);

set local role jeeker_system;
select lives_ok(
  $$ insert into notifications (user_id, kind, path) values
     (md5('worker')::uuid, 'payment', '/bookings/' || md5('funded-job-booking')::uuid) $$,
  'the system role can write the payment notification'
);
select throws_ok($$ select id from notifications $$, '42501', null, 'the system role cannot read notifications');

select * from finish();
rollback;

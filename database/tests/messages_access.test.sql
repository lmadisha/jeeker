begin;
select plan(25);
\ir core_access_fixture.sql

update applications set status = 'hired' where id = md5('funded-job-application')::uuid;
update applications set status = 'rejected' where id = md5('refunded-job-application')::uuid;
insert into applications (id, job_id, worker_id, offering_id)
values (md5('suspended-client-application')::uuid, md5('suspended-job')::uuid,
        md5('worker')::uuid, md5('worker-offering')::uuid);
insert into applications (id, job_id, worker_id, offering_id)
values (md5('fresh-job-application')::uuid, md5('fresh-job')::uuid,
        md5('worker')::uuid, md5('worker-offering')::uuid);
update jobs set status = 'cancelled' where id = md5('fresh-job')::uuid;

insert into messages (application_id, sender_id, body) values
  (md5('suspended-application')::uuid, md5('client')::uuid, 'Private'),
  (md5('suspended-client-application')::uuid, md5('worker')::uuid, 'Private to client'),
  (md5('open-job-application')::uuid, md5('client')::uuid, 'Hello'),
  (md5('other-job-application')::uuid, md5('stranger')::uuid, 'Other thread');

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty($$ select 1 from messages where body = 'Hello' $$, 'job client can read');
select lives_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('client')::uuid, 'Client reply') $$, 'client can send');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('worker')::uuid, 'Spoof') $$, '42501', null, 'sender must be the actor');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('refunded-job-application')::uuid, md5('client')::uuid, 'Rejected') $$, '42501', null, 'rejected thread forbids the client sending');
select is((select writable from public.chat_thread(md5('fresh-job-application')::uuid)),
  false, 'a closed application thread is read-only for the client');
select throws_ok($$ update messages set body = 'Edited' $$, '42501', null, 'no update grant');
select throws_ok($$ delete from messages $$, '42501', null, 'no delete grant');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty($$ select 1 from messages where body = 'Hello' $$, 'applicant can read');
select lives_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('worker')::uuid, 'Applicant reply') $$, 'applicant can send');
select lives_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('funded-job-application')::uuid, md5('worker')::uuid, 'Hired reply') $$, 'hired applicant can send');
update applications set status = 'withdrawn' where id = md5('open-job-application')::uuid;
select isnt_empty($$ select 1 from messages where body = 'Hello' $$, 'closed thread remains visible');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('worker')::uuid, 'Closed') $$, '42501', null, 'closed thread forbids sending');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('refunded-job-application')::uuid, md5('worker')::uuid, 'Rejected') $$, '42501', null, 'rejected thread forbids the applicant sending');
select is((select writable from public.chat_thread(md5('fresh-job-application')::uuid)),
  false, 'a closed application thread is read-only for the applicant');

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select results_eq(
  $$ select body from messages $$,
  $$ values ('Other thread'::text) $$,
  'a client sees only messages in their own thread'
);
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('stranger')::uuid, 'Foreign') $$, '42501', null, 'stranger cannot send');

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select is_empty($$ select 1 from messages $$, 'suspended party sees no messages');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('suspended-application')::uuid, md5('suspended')::uuid, 'Suspended') $$, '42501', null, 'suspended party cannot send');

select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('suspended-client-application')::uuid, md5('suspended')::uuid, 'Suspended client') $$, '42501', null, 'suspended client cannot send');

select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty($$ select 1 from messages $$, 'support sees no messages');
set local app.user_id = '';
select is_empty($$ select 1 from messages $$, 'anonymous sees no messages');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('worker')::uuid, 'Anonymous') $$, '42501', null, 'anonymous cannot send');
set local app.system = 'on';
select isnt_empty($$ select 1 from messages $$, 'system context can read');
select throws_ok($$ insert into messages (application_id, sender_id, body)
  values (md5('open-job-application')::uuid, md5('worker')::uuid, 'System') $$, '42501', null, 'system context cannot send');

reset role;
set local role jeeker_readonly;
select throws_ok($$ select 1 from messages $$, '42501', null, 'readonly role has no select');

select * from finish();
rollback;

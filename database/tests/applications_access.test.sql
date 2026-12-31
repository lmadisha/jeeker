begin;
select plan(44);
\ir core_access_fixture.sql

set local role jeeker_app;

-- SELECT
select pg_temp.act_as(md5('worker')::uuid::text);
select isnt_empty(
  $$ select 1 from applications where id = md5('open-job-application')::uuid $$,
  'the worker can see the application'
);
select pg_temp.act_as(md5('client')::uuid::text);
select isnt_empty(
  $$ select 1 from applications where id = md5('open-job-application')::uuid $$,
  'the client can see the application'
);
select pg_temp.act_as(md5('stranger')::uuid::text);
select results_eq(
  $$ select id from applications
     where id in (md5('open-job-application')::uuid, md5('other-job-application')::uuid) $$,
  $$ values (md5('other-job-application')::uuid) $$,
  'a client sees only the application to their own job'
);

-- INSERT
select pg_temp.act_as(md5('worker')::uuid::text);
select lives_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('fresh-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  'an active worker can apply under their own ID'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('fresh-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  '23505', null, 'a worker can apply to the same job only once'
);
select pg_temp.act_as(md5('stranger')::uuid::text);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  '42501', null, 'a worker cannot forge an applicant'
);
select pg_temp.act_as(md5('worker')::uuid::text);

select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id, status)
     values (md5('vacant-job')::uuid, md5('worker')::uuid, md5('suspended-offering')::uuid, 'pending') $$,
  '42501', null, 'a worker cannot apply with another worker offering'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id, status)
     values (md5('paused-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid, 'pending') $$,
  '42501', null, 'a worker cannot apply when applications are paused'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id, status)
     values (md5('closed-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid, 'pending') $$,
  '42501', 'job is not open', 'the insert guard refuses applications to a job held for review'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id, status)
     values (md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid, 'hired') $$,
  '42501', null, 'a worker cannot insert a hired application'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('suspended-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  '42501', null, 'a worker cannot apply to an open job posted by a suspended client'
);
reset role;
update users set suspended_at = null where id = md5('suspended')::uuid;
set local role jeeker_app;
select lives_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('suspended-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  'a worker can apply to the open job once the client is restored'
);
-- The client's limit on applicants (#81). `suspended` is active again here and has an offering.
select pg_temp.act_as(md5('client')::uuid::text);
select lives_ok(
  $$ update jobs set applicant_cap = 1 where id = md5('vacant-job')::uuid $$,
  'a client can limit the applicants of their job'
);
select throws_ok(
  $$ update jobs set workers_needed = 2 where id = md5('vacant-job')::uuid $$,
  '23514', null, 'the limit cannot be lower than the workers needed'
);
select pg_temp.act_as(md5('worker')::uuid::text);
select is(public.job_is_full(md5('vacant-job')::uuid), false, 'a job with a free place is not full');
select lives_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  'a worker can take the last place'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  '23505', null, 'a worker who already applied to a full job hits the unique key, not the limit'
);
select pg_temp.act_as(md5('suspended')::uuid::text);
select is(public.job_is_full(md5('vacant-job')::uuid), true, 'another worker can ask whether the job is full');
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('vacant-job')::uuid, md5('suspended')::uuid, md5('suspended-offering')::uuid) $$,
  'JK008', null, 'nobody can apply beyond the limit'
);
reset role;
update applications set status = 'rejected' where job_id = md5('vacant-job')::uuid and worker_id = md5('worker')::uuid;
set local role jeeker_app;
select is(public.job_is_full(md5('vacant-job')::uuid), true, 'a rejected application keeps its place');
reset role;
update applications set status = 'pending' where job_id = md5('vacant-job')::uuid and worker_id = md5('worker')::uuid;
set local role jeeker_app;
select pg_temp.act_as(md5('stranger')::uuid::text);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('vacant-job')::uuid, md5('stranger')::uuid, md5('suspended-offering')::uuid) $$,
  '42501', null, 'somebody who may not apply is not told that the job is full'
);
select pg_temp.act_as(md5('worker')::uuid::text);
update applications set status = 'withdrawn' where job_id = md5('vacant-job')::uuid and worker_id = md5('worker')::uuid;
select pg_temp.act_as(md5('suspended')::uuid::text);
select lives_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('vacant-job')::uuid, md5('suspended')::uuid, md5('suspended-offering')::uuid) $$,
  'a withdrawn application frees its place'
);
select is(has_function_privilege('public', 'public.job_is_full(uuid, boolean)', 'execute'), false, 'public cannot run job_is_full');
select pg_temp.act_as(md5('worker')::uuid::text);
-- UPDATE
select isnt_empty(
  $$ update applications set note = 'Edited' where id = md5('open-job-application')::uuid returning id $$,
  'the applicant can edit the application'
);
select throws_ok(
  $$ update applications set status = 'hired' where id = md5('open-job-application')::uuid $$,
  '42501', null, 'a worker cannot hire themselves'
);
select throws_ok(
  $$ update applications set shortlisted = true where id = md5('open-job-application')::uuid $$,
  '42501', null, 'a worker cannot shortlist themselves'
);
select pg_temp.act_as(md5('client')::uuid::text);
select isnt_empty(
  $$ update applications set shortlisted = true where id = md5('open-job-application')::uuid returning id $$,
  'the job owner can shortlist the applicant'
);
select throws_ok(
  $$ update applications set note = 'Changed' where id = md5('open-job-application')::uuid $$,
  '42501', null, 'a client cannot edit the application note'
);
select throws_ok(
  $$ update applications set status = 'hired' where id = md5('open-job-application')::uuid $$,
  '42501', null, 'a client cannot bypass verified funding to set hired'
);
select pg_temp.act_as(md5('stranger')::uuid::text);
select is_empty(
  $$ update applications set shortlisted = false where id = md5('open-job-application')::uuid returning id $$,
  'a stranger cannot edit an application'
);

select pg_temp.act_as(md5('worker')::uuid::text);
select isnt_empty(
  $$ update applications set status = 'withdrawn' where id = md5('open-job-application')::uuid returning id $$,
  'a worker can withdraw a pending application'
);
select pg_temp.act_as(md5('client')::uuid::text);
select isnt_empty(
  $$ update applications set status = 'rejected' where job_id = md5('fresh-job')::uuid returning id $$,
  'a client can reject a pending applicant'
);

select pg_temp.act_as(md5('suspended')::uuid::text);
update jobs set status = 'cancelled' where id = md5('suspended-job')::uuid;
select throws_ok(
  $$ update applications set status = 'rejected' where job_id = md5('suspended-job')::uuid $$,
  '42501', null, 'a client cannot reject a closed application'
);
select throws_ok(
  $$ update applications set status = 'pending' where job_id = md5('suspended-job')::uuid $$,
  '42501', null, 'a client cannot restore a closed application to pending'
);
select pg_temp.act_as(md5('worker')::uuid::text);
select throws_ok(
  $$ update applications set status = 'withdrawn' where job_id = md5('suspended-job')::uuid $$,
  '42501', null, 'a worker cannot withdraw a closed application'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('suspended-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  '42501', 'job is not open', 'the insert guard refuses applications after a job is cancelled'
);

set local role jeeker_system;
select isnt_empty(
  $$ update applications set status = 'hired' where id = md5('funded-job-application')::uuid returning id $$,
  'system can record a hire after funding'
);

-- my_application_jobs(): what the applicant needs of a job that its policy hides.
reset role;
update jobs set area = 'Test area' where id = md5('refunded-job')::uuid;
set local role jeeker_app;
select pg_temp.act_as(md5('worker')::uuid::text);
select is_empty($$ select 1 from jobs where id = md5('refunded-job')::uuid $$, 'the filled job is hidden from the applicant');
select results_eq(
  $$ select title, starts_at, area from public.my_application_jobs() where id = md5('refunded-job')::uuid $$,
  $$ values ('refunded-job'::text, now(), 'Test area'::text) $$,
  'the applicant gets title, time and area of the hidden job'
);
select pg_temp.act_as(md5('stranger')::uuid::text);
select is_empty($$ select * from public.my_application_jobs() $$, 'another worker gets none of these jobs');
select pg_temp.act_as(md5('client')::uuid::text);
select is_empty($$ select * from public.my_application_jobs() $$, 'the client gets none of these jobs');
select pg_temp.act_as(md5('suspended')::uuid::text);
select isnt_empty($$ select * from public.my_application_jobs() $$, 'this applicant has a job while they are active');
reset role;
update users set suspended_at = now() where id = md5('suspended')::uuid;
set local role jeeker_app;
select is_empty($$ select * from public.my_application_jobs() $$, 'a suspended applicant gets none of their jobs');
set local app.user_id = '';
select is_empty($$ select * from public.my_application_jobs() $$, 'without an actor there is nothing');

select * from finish();
rollback;

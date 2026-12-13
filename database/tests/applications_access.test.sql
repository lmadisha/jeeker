begin;
select plan(20);
\ir core_access_fixture.sql

set local role jeeker_app;

-- SELECT
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ select 1 from applications where id = md5('open-job-application')::uuid $$,
  'the worker can see the application'
);
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from applications where id = md5('open-job-application')::uuid $$,
  'the client can see the application'
);
set local app.system = 'off';
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select results_eq(
  $$ select id from applications
     where id in (md5('open-job-application')::uuid, md5('other-job-application')::uuid) $$,
  $$ values (md5('other-job-application')::uuid) $$,
  'a client sees only the application to their own job'
);

-- INSERT
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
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
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('closed-job')::uuid, md5('stranger')::uuid, md5('worker-offering')::uuid) $$,
  '42501', null, 'a worker cannot forge an applicant'
);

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
  '42501', null, 'a worker cannot apply to a job held for review'
);
select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id, status)
     values (md5('vacant-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid, 'hired') $$,
  '42501', null, 'a worker cannot insert a hired application'
);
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
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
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
set local app.system = 'off';
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ update applications set shortlisted = false where id = md5('open-job-application')::uuid returning id $$,
  'a stranger cannot edit an application'
);

select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ update applications set status = 'withdrawn' where id = md5('open-job-application')::uuid returning id $$,
  'a worker can withdraw a pending application'
);
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ update applications set status = 'rejected' where job_id = md5('fresh-job')::uuid returning id $$,
  'a client can reject a pending applicant'
);
set local role jeeker_system;
select isnt_empty(
  $$ update applications set status = 'hired' where id = md5('funded-job-application')::uuid returning id $$,
  'system can record a hire after funding'
);

select * from finish();
rollback;

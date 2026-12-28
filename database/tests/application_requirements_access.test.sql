begin;
select plan(12);
\ir core_access_fixture.sql

insert into category_requirements (id, category_id, name, is_active)
values (md5('first-aid')::uuid, md5('category')::uuid, 'First aid', true),
       (md5('retired')::uuid, md5('category')::uuid, 'Retired', false),
       (md5('elsewhere')::uuid, md5('extra-category')::uuid, 'Elsewhere', true);

create function pg_temp.certificate(actor text, requirement text, state certificate_status) returns void
language sql as $$
  insert into certificates (worker_id, requirement_id, storage_path, status, decided_at, decided_by)
  values (md5(actor)::uuid, md5(requirement)::uuid, 'certificates/' || md5(actor)::uuid || '/fixture', state,
          case when state <> 'pending' then now() end, case when state <> 'pending' then md5('moderator')::uuid end)
$$;

set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
\set apply 'insert into applications (job_id, worker_id, offering_id) values (md5(''fresh-job'')::uuid, md5(''worker'')::uuid, md5(''worker-offering'')::uuid)'
\set apply_as_another 'insert into applications (job_id, worker_id, offering_id) values (md5(''fresh-job'')::uuid, md5(''stranger'')::uuid, md5(''worker-offering'')::uuid)'
\set apply_to_hidden_job 'insert into applications (job_id, worker_id, offering_id) values (md5(''suspended-job'')::uuid, md5(''worker'')::uuid, md5(''worker-offering'')::uuid)'

set local role jeeker_app;
select throws_ok(:'apply', 'JK006', 'a required certificate is missing', 'no certificate');
select throws_ok(:'apply_as_another', '42501', 'new row violates row-level security policy for table "applications"',
  'an application in the name of a worker without the certificate');
select throws_ok(:'apply_to_hidden_job', '42501', 'new row violates row-level security policy for table "applications"',
  'a job that the worker cannot see, without the certificate');

reset role;
select pg_temp.certificate('worker', 'first-aid', 'pending');
set local role jeeker_app;
select throws_ok(:'apply', 'JK006', 'a required certificate is missing', 'a pending certificate does not count');

reset role;
delete from certificates;
select pg_temp.certificate('worker', 'first-aid', 'rejected');
set local role jeeker_app;
select throws_ok(:'apply', 'JK006', 'a required certificate is missing', 'a rejected certificate does not count');

reset role;
delete from certificates;
select pg_temp.certificate('stranger', 'first-aid', 'approved');
set local role jeeker_app;
select throws_ok(:'apply', 'JK006', 'a required certificate is missing', 'another worker''s certificate does not count');
select throws_ok(:'apply_as_another', '42501', 'new row violates row-level security policy for table "applications"',
  'the same refusal in the name of a worker with the certificate');

reset role;
delete from certificates;
select pg_temp.certificate('worker', 'elsewhere', 'approved');
set local role jeeker_app;
select throws_ok(:'apply', 'JK006', 'a required certificate is missing', 'a certificate for another requirement does not count');

reset role;
delete from certificates;
insert into category_requirements (id, category_id, name) values (md5('safety')::uuid, md5('category')::uuid, 'Safety');
select pg_temp.certificate('worker', 'first-aid', 'approved');
set local role jeeker_app;
select throws_ok(:'apply', 'JK006', 'a required certificate is missing', 'one of two requirements is not enough');

select throws_ok(
  $$ insert into applications (job_id, worker_id, offering_id)
     values (md5('closed-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid) $$,
  '42501', 'job is not open', 'a job that is not open wins over a missing certificate'
);

reset role;
delete from certificates;
select pg_temp.certificate('worker', 'first-aid', 'approved'), pg_temp.certificate('worker', 'safety', 'approved');
set local role jeeker_app;
select throws_ok(:'apply_to_hidden_job', '42501', 'new row violates row-level security policy for table "applications"',
  'the same refusal with the certificate');
select isnt_empty(
  :'apply' || ' returning id',
  'saved when every active requirement is approved; an inactive one needs no certificate'
);

select * from finish();
rollback;

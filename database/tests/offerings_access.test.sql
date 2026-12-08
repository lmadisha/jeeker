begin;
select plan(15);
\ir core_access_fixture.sql

set local role jeeker_app;

-- SELECT
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from offerings where id = md5('worker-offering')::uuid $$,
  'signed-in actors can browse offerings'
);
set local app.system = 'off';
set local app.user_id = '';
select is_empty(
  $$ select 1 from offerings where id = md5('worker-offering')::uuid $$,
  'anonymous sessions cannot browse offerings'
);
set local app.system = 'off';
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select isnt_empty(
  $$ select 1 from offerings where id = md5('suspended-offering')::uuid $$,
  'suspended owners can see their own offering'
);
select is_empty(
  $$ select 1 from offerings where id = md5('worker-offering')::uuid $$,
  'suspended owners cannot browse other offerings'
);

-- INSERT
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into offerings (worker_id, category_id, base_location)
     values (md5('stranger')::uuid, md5('extra-category')::uuid, 'SRID=4326;POINT(18.42 -33.92)') $$,
  '42501', null, 'a worker cannot create an offering for another worker'
);
select throws_ok(
  $$ insert into offerings (worker_id, category_id, base_location, jobs_completed, rating_avg, cancellations)
     values (md5('worker')::uuid, md5('extra-category')::uuid, 'SRID=4326;POINT(18.42 -33.92)', 1, 5, 1) $$,
  '42501', null, 'a worker cannot create an offering with derived statistics'
);
select lives_ok(
  $$ insert into offerings (worker_id, category_id, base_location)
     values (md5('worker')::uuid, md5('extra-category')::uuid, 'SRID=4326;POINT(18.42 -33.92)') $$,
  'a worker can create their offering'
);
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ insert into offerings (worker_id, category_id, base_location)
     values (md5('client')::uuid, md5('extra-category')::uuid, 'SRID=4326;POINT(18.42 -33.92)') $$,
  '42501', null, 'a client without the worker role cannot create an offering'
);

-- UPDATE
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ update offerings set rate_cents = 5000 where id = md5('worker-offering')::uuid returning id $$,
  'an owner can edit an offering'
);
select is_empty(
  $$ update offerings set rate_cents = 5000 where id = md5('suspended-offering')::uuid returning id $$,
  'a worker cannot edit another offering'
);
select throws_ok(
  $$ update offerings set worker_id = md5('stranger')::uuid where id = md5('worker-offering')::uuid returning id $$,
  '42501', null, 'an owner cannot reassign an offering'
);
select throws_ok(
  $$ update offerings set jobs_completed = 1 where id = md5('worker-offering')::uuid $$,
  '42501', null, 'a worker cannot set jobs_completed'
);
select throws_ok(
  $$ update offerings set rating_avg = 5 where id = md5('worker-offering')::uuid $$,
  '42501', null, 'a worker cannot set rating_avg'
);
select throws_ok(
  $$ update offerings set cancellations = 1 where id = md5('worker-offering')::uuid $$,
  '42501', null, 'a worker cannot set cancellations'
);
set local app.system = 'on';
set local app.user_id = '';
select isnt_empty(
  $$ update offerings set jobs_completed = 1 where id = md5('worker-offering')::uuid returning id $$,
  'system can update derived statistics'
);

select * from finish();
rollback;

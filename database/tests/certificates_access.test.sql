begin;
select no_plan();
\ir core_access_fixture.sql

insert into category_requirements (id, category_id, name, is_active)
values (md5('requirement')::uuid, md5('category')::uuid, 'Safety certificate', true),
       (md5('inactive')::uuid, md5('category')::uuid, 'Former requirement', false),
       (md5('unrelated')::uuid, md5('extra-category')::uuid, 'Other certificate', true);

insert into certificates (worker_id, requirement_id, storage_path)
values (md5('stranger')::uuid, md5('requirement')::uuid, 'certificates/' || md5('stranger')::uuid || '/fixture');

insert into users (id, phone, first_name, surname, date_of_birth, admin_level, suspended_at)
values (md5('suspended-moderator')::uuid, 'test:suspended-moderator', 'Suspended', 'Fixture',
        '1990-01-01', 'moderator', now());

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', '', true);
select is_empty($$ select id from category_requirements $$, 'requirements require an active signed-in actor');

select set_config('app.user_id', md5('client')::uuid::text, true);
select is((select count(*) from category_requirements), 3::bigint, 'active signed-in clients can read requirements');
select throws_ok($$ insert into category_requirements (category_id, name) values (md5('category')::uuid, 'No write') $$,
  '42501', null, 'app cannot create requirements');
select throws_ok($$ update category_requirements set is_active = false $$, '42501', null, 'app cannot edit requirements');
select throws_ok($$ delete from category_requirements $$, '42501', null, 'app cannot delete requirements');
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('client')::uuid, md5('requirement')::uuid, 'certificates/' || md5('client')::uuid || '/fixture') $$,
  '42501', null, 'client-only actors cannot upload a certificate'
);

select set_config('app.user_id', md5('worker')::uuid::text, true);
select is_empty($$ select id from certificates $$, 'workers cannot read other workers’ certificates');
select lives_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('worker')::uuid || '/first') $$,
  'worker can upload for a category they offer'
);
select results_eq($$ select status::text from certificates $$, $$ values ('pending'::text) $$, 'worker can read their own status');
select throws_ok($$ select storage_path from certificates $$, '42501', null, 'workers cannot read storage paths');
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('worker')::uuid || '/duplicate') $$,
  '23505', null, 'only one pending submission per requirement'
);
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('stranger')::uuid, md5('requirement')::uuid, 'certificates/' || md5('stranger')::uuid || '/forged') $$,
  '42501', null, 'worker cannot insert for another actor'
);
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('unrelated')::uuid, 'certificates/' || md5('worker')::uuid || '/unrelated') $$,
  '42501', null, 'worker cannot submit for a category they do not offer'
);
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('inactive')::uuid, 'certificates/' || md5('worker')::uuid || '/inactive') $$,
  '42501', null, 'worker cannot submit for an inactive requirement'
);
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path, status)
     values (md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('worker')::uuid || '/approved', 'approved') $$,
  '42501', null, 'worker cannot insert a decision'
);
select is_empty($$ update certificates set status = 'approved' returning id $$, 'workers cannot decide');
select throws_ok($$ delete from certificates $$, '42501', null, 'workers cannot delete certificates');

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select is_empty($$ select id from category_requirements $$, 'suspended actors cannot read requirements');
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('suspended')::uuid, md5('requirement')::uuid, 'certificates/' || md5('suspended')::uuid || '/fixture') $$,
  '42501', null, 'suspended workers cannot upload'
);

select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty($$ select id from certificates $$, 'support cannot read other actors’ certificates');
select is_empty($$ update certificates set status = 'approved' returning id $$, 'support cannot decide');

select set_config('app.user_id', md5('suspended-moderator')::uuid::text, true);
select is_empty($$ select id from certificates $$, 'suspended moderators cannot read all certificates');
select is_empty($$ update certificates set status = 'approved' returning id $$, 'suspended moderators cannot decide');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is((select count(*) from certificates), 2::bigint, 'moderators can read all certificate statuses');
select throws_ok($$ update certificates set storage_path = 'changed' $$, '42501', null, 'moderators have no grant on immutable fields');
select throws_ok($$ update certificates set rejection_reason = 'Changed' $$, '42501', null, 'a pending update must record a decision');
select throws_ok(
  $$ update certificates set status = 'approved', decided_at = now(), decided_by = md5('super_admin')::uuid $$,
  '42501', null, 'the decision actor must be the current actor'
);
select throws_ok(
  $$ update certificates set status = 'approved', decided_by = md5('moderator')::uuid $$,
  '42501', null, 'a decision requires a timestamp'
);
select throws_ok(
  $$ update certificates set status = 'rejected', decided_at = now(), decided_by = md5('moderator')::uuid $$,
  '42501', null, 'a rejection requires a reason'
);
select isnt_empty(
  $$ update certificates set status = 'rejected', rejection_reason = 'Unreadable', decided_at = now(),
     decided_by = md5('moderator')::uuid where worker_id = md5('worker')::uuid returning id $$,
  'a moderator can reject a pending certificate'
);
select throws_ok(
  $$ update certificates set rejection_reason = 'Changed' where worker_id = md5('worker')::uuid $$,
  '42501', null, 'a decided submission cannot be edited'
);

select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('stranger')::uuid || '/wrong-prefix') $$,
  '23514', null, 'the object path must match the worker'
);
select lives_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('worker')::uuid || '/second') $$,
  'worker can upload again after rejection'
);

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from certificates), 3::bigint, 'super admins can read all certificate statuses');
select isnt_empty(
  $$ update certificates set status = 'approved', decided_at = now(), decided_by = md5('super_admin')::uuid
     where worker_id = md5('worker')::uuid and status = 'pending' returning id $$,
  'a super admin can approve a pending certificate'
);
select throws_ok($$ delete from certificates $$, '42501', null, 'super admins cannot delete certificates');
select ok(public.certificate_storage_path((select id from certificates where worker_id = md5('worker')::uuid and status = 'approved')) like 'certificates/' || md5('worker')::uuid || '/%', 'super admins can retrieve the storage path');
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select ok(public.certificate_storage_path((select id from certificates where worker_id = md5('worker')::uuid and status = 'approved')) like 'certificates/%', 'moderators can retrieve the storage path');
select set_config('app.user_id', md5('suspended-moderator')::uuid::text, true);
select is(public.certificate_storage_path((select id from public.certificates limit 1)), null::text, 'suspended moderators cannot retrieve the storage path');
select set_config('app.user_id', md5('support')::uuid::text, true);
select is(public.certificate_storage_path((select id from public.certificates limit 1)), null::text, 'support cannot retrieve the storage path');
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is(public.certificate_storage_path((select id from certificates where worker_id = md5('worker')::uuid and status = 'approved')), null::text, 'owners cannot retrieve the storage path');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);

select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into certificates (worker_id, requirement_id, storage_path)
     values (md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('worker')::uuid || '/third') $$,
  '23505', null, 'an approved certificate prevents a replacement'
);

reset role;
select throws_ok($$ update certificates set storage_path = 'changed' $$,
  '42501', 'Certificate submission fields are immutable', 'the trigger protects submission fields independently of grants');
select * from finish();
rollback;

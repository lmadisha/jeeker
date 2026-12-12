begin;
select plan(34);
\ir core_access_fixture.sql

insert into users (id, phone, first_name, surname, date_of_birth, admin_level, suspended_at)
values (md5('suspended-moderator')::uuid, 'test:suspended-moderator', 'Suspended', 'Fixture',
        '1990-01-01', 'moderator', now());

insert into public.id_documents (id, user_id, storage_path)
values (md5('client-document')::uuid, md5('client')::uuid, 'id-documents/' || md5('client')::uuid || '/private-fixture');

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is_empty($$ select id from id_documents $$, 'owners cannot see another user’s document');
select lives_ok(
  $$ insert into id_documents (user_id, storage_path)
     values (md5('worker')::uuid, 'id-documents/' || md5('worker')::uuid || '/first-fixture') $$,
  'the owner can submit a pending document'
);
select results_eq($$ select status::text from id_documents $$, $$ values ('pending'::text) $$, 'the owner can read their own status');
select throws_ok(
  $$ select storage_path from id_documents $$,
  '42501', null, 'owners cannot directly select storage paths'
);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path)
     values (md5('worker')::uuid, 'id-documents/' || md5('worker')::uuid || '/duplicate-fixture') $$,
  '23505', null, 'only one pending document per owner'
);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path)
     values (md5('stranger')::uuid, 'id-documents/' || md5('stranger')::uuid || '/other-fixture') $$,
  '42501', null, 'owners cannot submit for another user'
);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path, status)
     values (md5('worker')::uuid, 'id-documents/' || md5('worker')::uuid || '/approved-fixture', 'approved') $$,
  '42501', null, 'owners cannot submit their own decision'
);
select is_empty($$ update id_documents set status = 'approved' returning id $$, 'owners cannot decide a document');
select throws_ok($$ delete from id_documents $$, '42501', null, 'owners cannot delete');

select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path)
     values (md5('suspended')::uuid, 'id-documents/' || md5('suspended')::uuid || '/suspended-fixture') $$,
  '42501', null, 'suspended owners cannot submit'
);

select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty($$ select id from id_documents $$, 'support cannot see other users’ documents');
select is_empty($$ update id_documents set status = 'approved' returning id $$, 'support cannot decide documents');

select set_config('app.user_id', md5('suspended-moderator')::uuid::text, true);
select is_empty($$ select id from id_documents $$, 'suspended moderators cannot read submissions');
select is_empty(
  $$ update id_documents set status = 'approved', decided_at = now(),
     decided_by = md5('suspended-moderator')::uuid returning id $$,
  'suspended moderators cannot decide submissions'
);

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is((select count(*) from id_documents), 2::bigint, 'moderators can see all documents');
select throws_ok(
  $$ update id_documents set status = 'approved', decided_at = now(), decided_by = md5('super_admin')::uuid
     where user_id = md5('worker')::uuid $$,
  '42501', null, 'moderators cannot attribute a decision to another actor'
);
select throws_ok(
  $$ update id_documents set status = 'approved', decided_by = md5('moderator')::uuid
     where user_id = md5('worker')::uuid $$,
  '42501', null, 'moderators must record a decision timestamp'
);
select throws_ok(
  $$ update id_documents set status = 'rejected', decided_at = now(), decided_by = md5('moderator')::uuid
     where user_id = md5('worker')::uuid $$,
  '42501', null, 'moderators must give a reason for rejection'
);
select isnt_empty(
  $$ update id_documents set status = 'rejected', rejection_reason = 'Fixture reason',
     decided_at = now(), decided_by = md5('moderator')::uuid where user_id = md5('worker')::uuid returning id $$,
  'moderators can reject a pending submission'
);
select throws_ok(
  $$ update id_documents set rejection_reason = 'Changed fixture' where user_id = md5('worker')::uuid $$,
  '42501', null, 'the trigger disallows a second decision'
);
select throws_ok(
  $$ update id_documents set status = 'pending', decided_at = null, decided_by = null
     where user_id = md5('worker')::uuid $$,
  '42501', null, 'moderators cannot return a decided submission to pending'
);
select throws_ok($$ update id_documents set storage_path = 'different-fixture' $$, '42501', null, 'moderators cannot update storage paths');

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from id_documents), 2::bigint, 'super admins can see all documents');
select isnt_empty(
  $$ update id_documents set status = 'approved', decided_at = now(), decided_by = md5('super_admin')::uuid
     where user_id = md5('client')::uuid returning id $$,
  'super admins can approve a pending submission'
);
select is(
  public.id_document_storage_path(md5('client-document')::uuid),
  'id-documents/' || md5('client')::uuid || '/private-fixture',
  'super admins can retrieve the storage path'
);
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is(
  public.id_document_storage_path(md5('client-document')::uuid),
  'id-documents/' || md5('client')::uuid || '/private-fixture',
  'moderators can retrieve the storage path'
);
select set_config('app.user_id', md5('suspended-moderator')::uuid::text, true);
select is(public.id_document_storage_path(md5('client-document')::uuid), null::text, 'suspended moderators cannot retrieve the storage path');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is(public.id_document_storage_path(md5('client-document')::uuid), null::text, 'owners cannot retrieve the storage path');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path)
     values (md5('worker')::uuid, 'id-documents/' || md5('client')::uuid || '/wrong-owner') $$,
  '23514', null, 'the object path must belong to the submission owner'
);
select lives_ok(
  $$ insert into id_documents (user_id, storage_path)
     values (md5('worker')::uuid, 'id-documents/' || md5('worker')::uuid || '/second-fixture') $$,
  'owners can submit a fresh document after rejection'
);

reset role;
select throws_ok(
  $$ insert into id_documents (user_id, storage_path, decided_by)
     values (md5('stranger')::uuid, 'id-documents/' || md5('stranger')::uuid || '/fixture', md5('moderator')::uuid) $$,
  '23514', null, 'pending submissions cannot have partial decision metadata'
);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path, status, decided_at)
     values (md5('stranger')::uuid, 'id-documents/' || md5('stranger')::uuid || '/fixture', 'approved', now()) $$,
  '23514', null, 'decided submissions require a decision actor'
);
select throws_ok(
  $$ insert into id_documents (user_id, storage_path, status, decided_by)
     values (md5('stranger')::uuid, 'id-documents/' || md5('stranger')::uuid || '/fixture', 'approved', md5('moderator')::uuid) $$,
  '23514', null, 'decided submissions require a decision timestamp'
);
select throws_ok(
  $$ update id_documents set storage_path = 'changed-fixture' where user_id = md5('client')::uuid $$,
  '42501', 'ID document submission fields are immutable', 'the trigger protects immutable fields independently of grants'
);
select * from finish();
rollback;

begin;
select no_plan();
\ir core_access_fixture.sql

insert into public.users (id, phone, admin_level, suspended_at)
values (md5('inactive-staff')::uuid, 'test:inactive-staff', 'super_admin', now());
insert into public.id_documents (id, user_id, storage_path)
values (md5('verification-document')::uuid, md5('client')::uuid, 'id-documents/' || md5('client')::uuid || '/fixture');
insert into public.users (id, phone, admin_level, suspended_at)
values (md5('ex-moderator')::uuid, 'test:ex-moderator', 'moderator', now());
insert into public.users (id, phone, admin_level)
values (md5('demoted')::uuid, 'test:demoted', 'support');
insert into public.users (id, phone) values (md5('owner-a')::uuid, 'test:owner-a'), (md5('owner-b')::uuid, 'test:owner-b');
-- worker: rejected by the moderator. stranger: an older approved document and a newer pending one.
-- suspended: approved by a since-suspended moderator. owner-a, owner-b: decided by a demoted and a suspended staff member.
insert into public.id_documents (user_id, storage_path, status, decided_by, decided_at, created_at, rejection_reason)
select u, 'id-documents/' || u || '/fixture', s::id_document_status, b, now(), t, case when s = 'rejected' then 'Fixture' end
from (values
  (md5('worker')::uuid, 'rejected', md5('moderator')::uuid, now() - interval '1 day'),
  (md5('stranger')::uuid, 'approved', md5('moderator')::uuid, now() - interval '2 days'),
  (md5('suspended')::uuid, 'approved', md5('ex-moderator')::uuid, now() - interval '1 day'),
  (md5('owner-a')::uuid, 'approved', md5('demoted')::uuid, now() - interval '1 day')
) as d(u, s, b, t);
insert into public.id_documents (user_id, storage_path)
values (md5('stranger')::uuid, 'id-documents/' || md5('stranger')::uuid || '/newer');
select set_config('test.pending_id_count', (select count(*) from id_documents where status = 'pending')::text, true);

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'id_document.approve', 'id_document', md5('verification-document')::uuid) $$,
  'an active moderator can append as themselves'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'id_document.approve', 'id_document', md5('verification-document')::uuid) $$,
  '42501', null, 'a staff member cannot attribute an entry to someone else'
);
select is_empty($$ select id from audit_log $$, 'moderators cannot read the audit log');

select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('support')::uuid, 'id_document.approve', 'id_document', md5('verification-document')::uuid) $$,
  '42501', null, 'support cannot append an ID document decision'
);
select is_empty($$ select id from audit_log $$, 'support cannot read the audit log');
select is(public.admin_pending_id_document_count(), current_setting('test.pending_id_count')::bigint,
  'support can count pending documents without reading them');
select is_empty($$ select id from id_documents $$, 'the aggregate does not expose document rows to support');

select set_config('app.user_id', md5('finance')::uuid::text, true);
select is(public.admin_pending_id_document_count(), current_setting('test.pending_id_count')::bigint,
  'finance can count pending documents');
select is_empty($$ select id from audit_log $$, 'finance cannot read the audit log');

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('client')::uuid, 'id_document.approve', 'id_document', md5('verification-document')::uuid) $$,
  '42501', null, 'an active app user cannot append'
);
select is_empty($$ select id from audit_log $$, 'an app user cannot read the audit log');
select is(public.admin_pending_id_document_count(), null::bigint, 'app users cannot count pending documents');

select set_config('app.user_id', md5('inactive-staff')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('inactive-staff')::uuid, 'id_document.approve', 'id_document', md5('verification-document')::uuid) $$,
  '42501', null, 'a suspended super admin cannot append'
);
select is_empty($$ select id from audit_log $$, 'a suspended super admin cannot read the audit log');
select is(public.admin_pending_id_document_count(), null::bigint, 'suspended staff cannot count pending documents');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'notification requires a matching completed decision'
);
update id_documents set status = 'approved', decided_at = now(), decided_by = md5('moderator')::uuid
 where id = md5('verification-document')::uuid;
select lives_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'id_document_approved', '/verify-id') $$,
  'the deciding moderator can notify the owner of the matching decision'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'id_document_rejected', '/verify-id') $$,
  '42501', null, 'the outcome must match the decision'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('client')::uuid, 'id_document_approved', '/verify-id', '{"job_title":"private fixture"}') $$,
  '42501', null, 'verification notices cannot attach private text'
);

select lives_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'id_document_rejected', '/verify-id') $$,
  'the deciding moderator can notify the owner of a rejection'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'a decision cannot be announced twice'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'id_document_rejected', '/verify-id') $$,
  '42501', null, 'a rejection cannot be announced twice'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('owner-b')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'a user with no decided document cannot be notified'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('stranger')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'an older decision does not count while a newer document is pending'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, details)
     values (md5('moderator')::uuid, 'id_document.reject', 'id_document', md5('verification-document')::uuid, '[]') $$,
  '23514', null, 'audit details must be an object'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, details)
     values (md5('moderator')::uuid, 'id_document.reject', 'id_document', md5('verification-document')::uuid,
             jsonb_build_object('reason', repeat('x', 3000))) $$,
  '23514', null, 'audit details are size limited'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'other.action', 'id_document', md5('verification-document')::uuid) $$,
  '23514', null, 'only listed actions can be audited'
);

select set_config('app.user_id', md5('ex-moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('suspended')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'a suspended moderator cannot notify'
);
select set_config('app.user_id', md5('demoted')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('owner-a')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'a demoted moderator cannot notify'
);

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'id_document_approved', '/verify-id') $$,
  '42501', null, 'another admin cannot send a notice for the decision'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'id_document.approve', 'id_document', md5('verification-document')::uuid) $$,
  'active super admins can append as themselves'
);
select is((select count(*) from audit_log where target_id = md5('verification-document')::uuid), 2::bigint,
  'active super admins can read the audit log');
select throws_ok($$ update audit_log set action = 'changed' $$, '42501', null, 'super admins have no update grant');
select throws_ok($$ delete from audit_log $$, '42501', null, 'super admins have no delete grant');

reset role;
select throws_ok($$ update audit_log set action = 'changed' $$, '42501', 'The audit log is append-only', 'trigger blocks updates');
select throws_ok($$ delete from audit_log $$, '42501', 'The audit log is append-only', 'trigger blocks deletes');
select throws_ok($$ truncate audit_log $$, '42501', 'The audit log is append-only', 'trigger blocks truncation');

select * from finish();
rollback;

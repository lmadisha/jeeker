begin;
select no_plan();
\ir core_access_fixture.sql

insert into category_requirements (id, category_id, name)
values (md5('requirement')::uuid, md5('category')::uuid, 'Safety certificate');
insert into users (id, phone, admin_level, suspended_at)
values (md5('ex-moderator')::uuid, 'test:ex-moderator', 'moderator', now());
insert into users (id, phone) values (md5('owner-a')::uuid, 'test:owner-a');
-- worker: pending. stranger: approved by the moderator and then newer pending. owner-a: decided by a suspended moderator.
insert into certificates (id, worker_id, requirement_id, storage_path, status, decided_by, decided_at, created_at)
values (md5('cert-a')::uuid, md5('owner-a')::uuid, md5('requirement')::uuid,
        'certificates/' || md5('owner-a')::uuid || '/fixture', 'approved', md5('ex-moderator')::uuid, now(), now() - interval '1 day');
insert into certificates (id, worker_id, requirement_id, storage_path)
values (md5('cert-worker')::uuid, md5('worker')::uuid, md5('requirement')::uuid,
        'certificates/' || md5('worker')::uuid || '/fixture');
insert into certificates (id, worker_id, requirement_id, storage_path)
values (md5('cert-stranger')::uuid, md5('stranger')::uuid, md5('requirement')::uuid,
        'certificates/' || md5('stranger')::uuid || '/fixture');
select set_config('test.pending_count', (select count(*) from certificates where status = 'pending')::text, true);

select ok(
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'audit_log_check') ~ 'job\.remove',
  'the audit list includes the certificate and job actions'
);

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'certificate.approve', 'certificate', md5('cert-worker')::uuid) $$,
  'a moderator can append a certificate approval'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, details)
     values (md5('moderator')::uuid, 'certificate.reject', 'certificate', md5('cert-stranger')::uuid, '{"reason":"Unreadable"}') $$,
  'a moderator can append a certificate rejection'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'certificate.approve', 'id_document', md5('cert-worker')::uuid) $$,
  '23514', null, 'a certificate action needs the certificate target type'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'certificate.approve', 'certificate', md5('cert-worker')::uuid) $$,
  '42501', null, 'a staff member cannot attribute a certificate entry to someone else'
);
select is(public.admin_pending_certificate_count(), current_setting('test.pending_count')::bigint,
  'a moderator can count pending certificates');

select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('support')::uuid, 'certificate.approve', 'certificate', md5('cert-worker')::uuid) $$,
  '42501', null, 'support cannot append a certificate decision'
);
select is(public.admin_pending_certificate_count(), current_setting('test.pending_count')::bigint,
  'support can count pending certificates without reading them');
select is_empty($$ select id from certificates $$, 'the aggregate does not expose certificate rows to support');

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('client')::uuid, 'certificate.approve', 'certificate', md5('cert-worker')::uuid) $$,
  '42501', null, 'an app user cannot append a certificate decision'
);
select is(public.admin_pending_certificate_count(), null::bigint, 'app users cannot count pending certificates');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'a certificate notice requires a matching completed decision'
);
update certificates set status = 'approved', decided_at = now(), decided_by = md5('moderator')::uuid
 where id = md5('cert-worker')::uuid;
select lives_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates') $$,
  'the deciding moderator can notify the worker of an approval'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'a decision cannot be announced twice'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'certificate_rejected', '/certificates') $$,
  '42501', null, 'the outcome must match the decision'
);
update certificates set status = 'rejected', rejection_reason = 'Unreadable', decided_at = now(), decided_by = md5('moderator')::uuid
 where id = md5('cert-stranger')::uuid;
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('stranger')::uuid, 'certificate_rejected', '/certificates', '{"job_title":"private fixture"}') $$,
  '42501', null, 'certificate notices cannot attach text'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('stranger')::uuid, 'certificate_rejected', '/verify-id') $$,
  '42501', null, 'a certificate notice must point at /certificates'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('stranger')::uuid, 'certificate_rejected', '/certificates') $$,
  'the deciding moderator can notify the worker of a rejection'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'a user with no decided certificate cannot be notified'
);

select set_config('app.user_id', md5('ex-moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('owner-a')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'a suspended moderator cannot notify'
);
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('owner-a')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'another admin cannot announce a decision they did not make'
);
select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'support cannot send a certificate notice'
);

select * from finish();
rollback;

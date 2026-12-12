begin;
select no_plan();
\ir core_access_fixture.sql

insert into category_requirements (id, category_id, name)
values (md5('requirement')::uuid, md5('category')::uuid, 'Safety certificate'),
       (md5('requirement-2')::uuid, md5('category')::uuid, 'First aid');
insert into users (id, phone, admin_level, suspended_at)
values (md5('ex-moderator')::uuid, 'test:ex-moderator', 'moderator', now());
insert into users (id, phone) values (md5('owner-a')::uuid, 'test:owner-a');
-- worker: two pending certificates (one per requirement). stranger: an older approved certificate and a newer pending one.
-- owner-a: approved by a since-suspended moderator, with a fresh audit row.
insert into certificates (id, worker_id, requirement_id, storage_path, status, decided_by, decided_at, created_at)
values (md5('cert-a')::uuid, md5('owner-a')::uuid, md5('requirement')::uuid,
        'certificates/' || md5('owner-a')::uuid || '/fixture', 'approved', md5('ex-moderator')::uuid, now(), now() - interval '1 day'),
       (md5('cert-stranger-old')::uuid, md5('stranger')::uuid, md5('requirement')::uuid,
        'certificates/' || md5('stranger')::uuid || '/old', 'approved', md5('moderator')::uuid, now() - interval '1 day', now() - interval '2 days');
insert into certificates (id, worker_id, requirement_id, storage_path)
values (md5('cert-worker')::uuid, md5('worker')::uuid, md5('requirement')::uuid, 'certificates/' || md5('worker')::uuid || '/one'),
       (md5('cert-worker-2')::uuid, md5('worker')::uuid, md5('requirement-2')::uuid, 'certificates/' || md5('worker')::uuid || '/two'),
       (md5('cert-stranger-new')::uuid, md5('stranger')::uuid, md5('requirement-2')::uuid, 'certificates/' || md5('stranger')::uuid || '/new');
insert into audit_log (actor_id, action, target_type, target_id, created_at)
values (md5('ex-moderator')::uuid, 'certificate.approve', 'certificate', md5('cert-a')::uuid, now()),
       (md5('moderator')::uuid, 'certificate.approve', 'certificate', md5('cert-stranger-old')::uuid, now() - interval '10 minutes');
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
     values (md5('moderator')::uuid, 'certificate.approve', 'certificate', md5('early-1')::uuid) $$,
  'a moderator can append a certificate approval'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, details)
     values (md5('moderator')::uuid, 'certificate.reject', 'certificate', md5('early-2')::uuid, '{"reason":"Unreadable"}') $$,
  'a moderator can append a certificate rejection'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'certificate.approve', 'id_document', md5('early-1')::uuid) $$,
  '23514', null, 'a certificate action needs the certificate target type'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'certificate.approve', 'certificate', md5('early-1')::uuid) $$,
  '42501', null, 'a staff member cannot attribute a certificate entry to someone else'
);
select is(public.admin_pending_certificate_count(), current_setting('test.pending_count')::bigint,
  'a moderator can count pending certificates');

select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('support')::uuid, 'certificate.approve', 'certificate', md5('early-1')::uuid) $$,
  '42501', null, 'support cannot append a certificate decision'
);
select is(public.admin_pending_certificate_count(), current_setting('test.pending_count')::bigint,
  'support can count pending certificates without reading them');
select is_empty($$ select id from certificates $$, 'the aggregate does not expose certificate rows to support');

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('client')::uuid, 'certificate.approve', 'certificate', md5('early-1')::uuid) $$,
  '42501', null, 'an app user cannot append a certificate decision'
);
select is(public.admin_pending_certificate_count(), null::bigint, 'app users cannot count pending certificates');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'a certificate notice requires a completed decision'
);
update certificates set status = 'approved', decided_at = now(), decided_by = md5('moderator')::uuid
 where id = md5('cert-worker')::uuid;
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'a decision with no audit row cannot be announced'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'certificate.approve', 'certificate', md5('cert-worker')::uuid) $$,
  'the moderator audits the approval'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates') $$,
  '42501', null, 'the notice must name the certificate'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates',
             jsonb_build_object('certificateId', md5('cert-worker')::uuid, 'job_title', 'private fixture')) $$,
  '42501', null, 'certificate notices cannot attach text'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_rejected', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'the outcome must match the decision'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/verify-id', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'a certificate notice must point at /certificates'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('client')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'the notice goes to the certificate''s worker only'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  'the deciding moderator can notify the worker of an approval'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '23505', null, 'a decision cannot be announced twice (unique index)'
);

-- A second certificate for the same worker has its own notice.
update certificates set status = 'rejected', rejection_reason = 'Unreadable', decided_at = now(), decided_by = md5('moderator')::uuid
 where id = md5('cert-worker-2')::uuid;
insert into audit_log (actor_id, action, target_type, target_id, details)
values (md5('moderator')::uuid, 'certificate.reject', 'certificate', md5('cert-worker-2')::uuid, '{"reason":"Unreadable"}');
select lives_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_rejected', '/certificates', jsonb_build_object('certificateId', md5('cert-worker-2')::uuid)) $$,
  'a later certificate for the same worker gets its own notice'
);

-- Guard trigger: a decided certificate cannot be decided again, and the decider must be the actor.
select throws_ok(
  $$ update certificates set status = 'rejected', rejection_reason = 'Changed', decided_at = now(), decided_by = md5('moderator')::uuid
     where id = md5('cert-worker')::uuid $$,
  '42501', null, 'a decided certificate cannot be decided again'
);
select throws_ok(
  $$ update certificates set status = 'approved', decided_at = now(), decided_by = md5('super_admin')::uuid
     where id = md5('cert-stranger-new')::uuid $$,
  '42501', null, 'decided_by must be the current actor'
);

-- Stale audit, and a pending certificate.
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('stranger')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-stranger-old')::uuid)) $$,
  '42501', null, 'an audit row older than five minutes does not count'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('stranger')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-stranger-new')::uuid)) $$,
  '42501', null, 'a newer pending certificate cannot be announced as decided'
);

select set_config('app.user_id', md5('ex-moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('owner-a')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-a')::uuid)) $$,
  '42501', null, 'a suspended moderator cannot notify'
);
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('owner-a')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-a')::uuid)) $$,
  '42501', null, 'another admin cannot announce a decision they did not make'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'certificate.approve', 'certificate', md5('cert-stranger-new')::uuid) $$,
  'a super admin can write a certificate audit row'
);
select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'support cannot send a certificate notice'
);
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is_empty(
  $$ update certificates set status = 'approved', decided_at = now(), decided_by = md5('finance')::uuid
     where id = md5('cert-stranger-new')::uuid returning id $$,
  'finance cannot decide a certificate'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('finance')::uuid, 'certificate.approve', 'certificate', md5('cert-stranger-new')::uuid) $$,
  '42501', null, 'finance cannot write a certificate audit row'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('worker')::uuid, 'certificate_approved', '/certificates', jsonb_build_object('certificateId', md5('cert-worker')::uuid)) $$,
  '42501', null, 'finance cannot send a certificate notice'
);

select * from finish();
rollback;

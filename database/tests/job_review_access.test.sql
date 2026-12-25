begin;
select no_plan();
\ir core_access_fixture.sql

-- closed-job (client) is already held. These are held too: a job to remove, one nobody audited, a spare and one posted by staff.
insert into users (id, phone, admin_level, suspended_at)
values (md5('ex-moderator')::uuid, 'test:ex-moderator', 'moderator', now());
insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
select md5(job)::uuid, md5(client)::uuid, md5('category')::uuid, job, 'Fixture', now(),
       'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'in_review'
from (values ('remove-job', 'stranger'), ('unaudited-job', 'client'), ('spare-job', 'client'), ('stale-job', 'client'), ('wrong-job', 'client'), ('staff-job', 'moderator')) as jobs(job, client);

insert into users (id, phone, is_worker)
values (md5('withdrawn-worker')::uuid, 'test:withdrawn-worker', true);
insert into offerings (id, worker_id, category_id, base_location)
select md5(worker || '-offering')::uuid, md5(worker)::uuid, md5('category')::uuid,
       'SRID=4326;POINT(18.42 -33.92)'
from (values ('stranger'), ('withdrawn-worker')) as workers(worker);
insert into applications (job_id, worker_id, offering_id, status, shortlisted)
select md5('fresh-job')::uuid, md5(worker)::uuid, md5(worker || '-offering')::uuid,
       status::application_status, true
from (values ('worker', 'pending'), ('stranger', 'hired'), ('suspended', 'rejected'),
             ('withdrawn-worker', 'withdrawn')) as applicants(worker, status);
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
select md5('other-job-booking')::uuid, j.id, a.id, j.client_id, a.worker_id, j.price_cents, 1500, j.currency, j.starts_at
from jobs j join applications a on a.job_id = j.id
where j.id = md5('other-job')::uuid;

set local role jeeker_app;
set local app.system = 'off';

-- Audit entries for job decisions.
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid) $$,
  '42501', null, 'no notice before the decision exists'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job.release', 'job', md5('closed-job')::uuid) $$,
  'an active moderator can audit a release as themselves'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid) $$,
  '42501', null, 'no release notice while the job is still held'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'job.release', 'job', md5('closed-job')::uuid) $$,
  '42501', null, 'a staff member cannot attribute a job decision to someone else'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job-delete', 'job', md5('closed-job')::uuid) $$,
  '42501', null, 'only listed actions can be audited'
);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job.release', 'Bad Type', md5('closed-job')::uuid) $$,
  '42501', null, 'a malformed target type is refused'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'certificate.approve', 'certificate', md5('closed-job')::uuid) $$,
  'the full list keeps the certificate actions valid'
);
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'id_document.approve', 'id_document', md5('closed-job')::uuid) $$,
  'the full list keeps the ID document actions valid'
);
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.release'), true, 'the moderator sees their own release');
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.remove'), false, 'the other outcome is not theirs');
select is(public.job_decided_by_actor(md5('remove-job')::uuid, 'job.release'), false, 'another job is not theirs');
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'id_document.approve'), false, 'only job actions are answered');
select is_empty($$ select id from audit_log $$, 'moderators cannot read the audit log');

-- Active moderators and super admins can decide held jobs or remove unbooked open jobs.
select throws_ok(
  $$ update jobs set status = 'cancelled' where id = md5('other-job')::uuid $$,
  '42501', null, 'a moderator cannot remove an open job while a booking awaits payment'
);
select throws_ok(
  $$ update jobs set status = 'cancelled', title = 'Changed' where id = md5('fresh-job')::uuid $$,
  '42501', null, 'a moderator cannot edit an open job while removing it'
);
select throws_ok(
  $$ update jobs set status = 'in_review' where id = md5('fresh-job')::uuid $$,
  '42501', null, 'a moderator cannot move an open job back to review'
);
reset role;
update bookings set status = 'cancelled' where id = md5('other-job-booking')::uuid;
set local role jeeker_app;
select isnt_empty(
  $$ update jobs set status = 'cancelled' where id = md5('other-job')::uuid returning id $$,
  'a moderator can remove an open job once its booking is cancelled'
);
select throws_ok(
  $$ update jobs set status = 'open' where id = md5('funded-job')::uuid $$,
  '42501', null, 'a moderator cannot reopen a filled job'
);
select throws_ok(
  $$ update jobs set status = 'open', title = 'Changed' where id = md5('closed-job')::uuid $$,
  '42501', null, 'a moderator cannot edit a held job while releasing it'
);
select throws_ok(
  $$ update jobs set status = 'filled' where id = md5('closed-job')::uuid $$,
  '42501', null, 'a held job cannot go anywhere but open or cancelled'
);
select lives_ok(
  $$ update jobs set status = 'open' where id = md5('closed-job')::uuid $$,
  'a moderator can release a held job'
);
select is((select status::text from jobs where id = md5('closed-job')::uuid), 'open', 'the released job is open');

-- Notices.
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_removed', '/jobs/' || md5('closed-job')::uuid) $$,
  '42501', null, 'the outcome must match the job status and the audit entry'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('worker')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid) $$,
  '42501', null, 'only the job''s client can be notified'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid, '{"job_title":"private text"}') $$,
  '42501', null, 'a notice may carry only the job''s own title'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid || '/applicants') $$,
  '42501', null, 'the notice path is the job page'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path, params)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid, jsonb_build_object('job_title', 'closed-job')) $$,
  'the deciding moderator can notify the client of the release'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('closed-job')::uuid) $$,
  '23505', null, 'a decision cannot be announced twice (unique index)'
);

-- Removal.
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, details)
     values (md5('moderator')::uuid, 'job.remove', 'job', md5('remove-job')::uuid, '{"reason":"Fixture"}') $$,
  'an active moderator can audit a removal'
);
select lives_ok(
  $$ update jobs set status = 'cancelled' where id = md5('remove-job')::uuid $$,
  'a moderator can remove a held job'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('stranger')::uuid, 'job_removed', '/jobs/' || md5('remove-job')::uuid) $$,
  'the deciding moderator can notify the client of the removal'
);

select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, details)
     values (md5('moderator')::uuid, 'job.remove', 'job', md5('fresh-job')::uuid, '{"reason":"Fixture"}') $$,
  'an active moderator can audit removal of an open job'
);
select isnt_empty(
  $$ update jobs set status = 'cancelled' where id = md5('fresh-job')::uuid returning id $$,
  'a moderator can remove an open job without a booking'
);
select lives_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_removed', '/jobs/' || md5('fresh-job')::uuid) $$,
  'the deciding moderator can notify the client after removing an open job'
);
select set_config('app.user_id', md5('client')::uuid::text, true);
select results_eq(
  $$ select status::text, worker_id, shortlisted from applications where job_id = md5('fresh-job')::uuid order by 1 $$,
  $$ values ('closed'::text, md5('worker')::uuid, false), ('hired', md5('stranger')::uuid, true),
            ('rejected', md5('suspended')::uuid, true), ('withdrawn', md5('withdrawn-worker')::uuid, true) $$,
  'removal closes and unshortlists the pending application and keeps the other applications unchanged'
);
select set_config('app.user_id', md5('moderator')::uuid::text, true);

-- A status change nobody audited cannot be announced, and the other staff cannot announce it.
select lives_ok(
  $$ update jobs set status = 'open' where id = md5('unaudited-job')::uuid $$,
  'a held job can be released'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('unaudited-job')::uuid) $$,
  '42501', null, 'a notice needs the actor''s audit entry'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('moderator')::uuid, 'job_released', '/jobs/' || md5('staff-job')::uuid) $$,
  '42501', null, 'staff cannot notify themselves about their own job'
);

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_removed', '/jobs/' || md5('closed-job')::uuid) $$,
  '42501', null, 'another admin cannot send a notice for the decision'
);
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.release'), false, 'another admin did not make the decision');
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'job.remove', 'job', md5('staff-job')::uuid) $$,
  'active super admins can audit as themselves'
);
select lives_ok(
  $$ update jobs set status = 'cancelled' where id = md5('staff-job')::uuid $$,
  'active super admins can decide a held job'
);

select set_config('app.user_id', md5('moderator')::uuid::text, true);
-- Open job: a removal notice is refused even with the actor's own removal audit row.
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job.remove', 'job', md5('closed-job')::uuid) $$,
  'a removal audit row exists for an open job'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_removed', '/jobs/' || md5('closed-job')::uuid) $$,
  '42501', null, 'a removal notice needs a cancelled job'
);
-- A stale audit row (older than 5 minutes) does not count.
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id, created_at)
     values (md5('moderator')::uuid, 'job.release', 'job', md5('stale-job')::uuid, now() - interval '10 minutes') $$,
  'an old release audit row exists'
);
select lives_ok($$ update jobs set status = 'open' where id = md5('stale-job')::uuid $$, 'the stale job is released');
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('stale-job')::uuid) $$,
  '42501', null, 'a stale audit row does not allow a notice'
);
-- A fresh audit row for the wrong outcome (release) on a cancelled job.
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job.release', 'job', md5('wrong-job')::uuid) $$,
  'a release audit row exists for the wrong-state job'
);
select lives_ok($$ update jobs set status = 'cancelled' where id = md5('wrong-job')::uuid $$, 'the wrong-state job is cancelled');
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('wrong-job')::uuid) $$,
  '42501', null, 'a release notice needs an open job'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_removed', '/jobs/' || md5('wrong-job')::uuid) $$,
  '42501', null, 'a removal notice needs a removal audit row'
);

-- Staff cannot notify about their own cancelled job: the audit row and status match, only the client rule fails.
select lives_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('moderator')::uuid, 'job.remove', 'job', md5('staff-job')::uuid) $$,
  'a removal audit row exists for the staff job'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('moderator')::uuid, 'job_removed', '/jobs/' || md5('staff-job')::uuid) $$,
  '42501', null, 'staff cannot notify themselves about their own cancelled job'
);

select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('finance')::uuid, 'job.release', 'job', md5('spare-job')::uuid) $$,
  '42501', null, 'finance cannot write a job audit entry'
);
select lives_ok($$ update jobs set status = 'open' where id = md5('spare-job')::uuid $$, 'the update does not error for finance');
select is((select status::text from jobs where id = md5('spare-job')::uuid), 'in_review', 'finance cannot decide a held job');
select is_empty(
  $$ update jobs set status = 'cancelled' where id = md5('open-job')::uuid returning id $$,
  'finance cannot remove an open job'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('stale-job')::uuid) $$,
  '42501', null, 'finance cannot write a job notice'
);
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.release'), false, 'finance has no decisions');

select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('support')::uuid, 'job.release', 'job', md5('unaudited-job')::uuid) $$,
  '42501', null, 'support cannot audit a job decision'
);
select is_empty(
  $$ update jobs set status = 'cancelled' where id = md5('open-job')::uuid returning id $$,
  'support cannot remove an open job'
);
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.release'), false, 'support has no decisions');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select is_empty(
  $$ update jobs set status = 'cancelled' where id = md5('open-job')::uuid returning id $$,
  'a worker cannot remove an open job'
);

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('client')::uuid, 'job.release', 'job', md5('unaudited-job')::uuid) $$,
  '42501', null, 'an app user cannot audit a job decision'
);
select throws_ok(
  $$ update jobs set status = 'open' where id = md5('spare-job')::uuid $$,
  '42501', null, 'a client cannot release a held job'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('unaudited-job')::uuid) $$,
  '42501', null, 'an app user cannot write a job decision notice'
);
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.release'), false, 'app users have no decisions');

select set_config('app.user_id', md5('ex-moderator')::uuid::text, true);
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('ex-moderator')::uuid, 'job.release', 'job', md5('unaudited-job')::uuid) $$,
  '42501', null, 'a suspended moderator cannot audit'
);
select throws_ok(
  $$ insert into notifications (user_id, kind, path)
     values (md5('client')::uuid, 'job_released', '/jobs/' || md5('unaudited-job')::uuid) $$,
  '42501', null, 'a suspended moderator cannot notify'
);
select is(public.job_decided_by_actor(md5('closed-job')::uuid, 'job.release'), false, 'a suspended moderator has no decisions');

select * from finish();
rollback;

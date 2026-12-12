begin;
select no_plan();
\ir core_access_fixture.sql

insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
values (md5('staff-job')::uuid, md5('moderator')::uuid, md5('category')::uuid, 'staff-job', 'Fixture', now(),
        'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'open');

insert into users (id, phone, admin_level, suspended_at)
values (md5('ex-moderator')::uuid, 'test:ex-moderator', 'moderator', now());
insert into users (id, phone) values (md5('no-level')::uuid, 'test:no-level');

-- Inserted as the owner role. The app role cannot write reports beyond its own insert.
insert into reports (id, reporter_id, target_user_id, target_job_id, reason, details, created_at) values
  (md5('r-worker')::uuid, md5('client')::uuid, md5('worker')::uuid, null, 'harassment', 'Rude', now() - interval '3 hours'),
  (md5('r-job')::uuid, md5('client')::uuid, null, md5('other-job')::uuid, 'unsafe', null, now() - interval '2 hours'),
  (md5('r-stranger-a')::uuid, md5('worker')::uuid, md5('stranger')::uuid, null, 'scam_or_fraud', null, now() - interval '90 minutes'),
  (md5('r-stranger-b')::uuid, md5('client')::uuid, md5('stranger')::uuid, null, 'other', null, now() - interval '80 minutes'),
  (md5('r-filed-by-mod')::uuid, md5('moderator')::uuid, md5('worker')::uuid, null, 'no_show', null, now() - interval '70 minutes'),
  (md5('r-about-mod')::uuid, md5('client')::uuid, md5('moderator')::uuid, null, 'other', null, now() - interval '60 minutes'),
  (md5('r-about-mod-job')::uuid, md5('client')::uuid, null, md5('staff-job')::uuid, 'unsafe', null, now() - interval '50 minutes'),
  (md5('r-legacy')::uuid, md5('stranger')::uuid, md5('client')::uuid, null, 'other', null, now() - interval '30 minutes'),
  (md5('r-old')::uuid, md5('client')::uuid, md5('suspended')::uuid, null, 'other', null, now() - interval '40 minutes');

update reports set status = 'closed' where id = md5('r-legacy')::uuid;

set local role jeeker_app;
set local app.system = 'off';

-- The queue.
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is((select array_agg(id order by created_at) from admin_open_reports()),
  array[md5('r-worker')::uuid, md5('r-job')::uuid, md5('r-stranger-a')::uuid, md5('r-stranger-b')::uuid, md5('r-old')::uuid],
  'a moderator sees open reports oldest first, without those they filed or that involve them');
select is((select open_for_target from admin_open_reports() where id = md5('r-stranger-a')::uuid), 2::bigint,
  'the queue counts open reports on the same target');
select is((select reporter_first_name || '/' || target_user_first_name from admin_open_reports() where id = md5('r-worker')::uuid),
  'client/worker', 'the queue names the reporter and the target by first name');
select is((select target_job_title from admin_open_reports() where id = md5('r-job')::uuid), 'other-job', 'a job report names the job');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from admin_open_reports()), 8::bigint, 'a super admin sees every open report, none involving them');
select set_config('app.user_id', md5('support')::uuid::text, true);
select is((select count(*) from admin_open_reports()), 0::bigint, 'support gets an empty queue');
select set_config('app.user_id', md5('ex-moderator')::uuid::text, true);
select is((select count(*) from admin_open_reports()), 0::bigint, 'a suspended moderator gets an empty queue');
select set_config('app.user_id', md5('no-level')::uuid::text, true);
select is((select count(*) from admin_open_reports()), 0::bigint, 'an actor with no level gets an empty queue');
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'an actor with no level cannot decide');
select set_config('app.user_id', md5('ex-moderator')::uuid::text, true);
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'a suspended moderator cannot decide');
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select count(*) from admin_open_reports()), 0::bigint, 'finance gets an empty queue');
select set_config('app.user_id', md5('client')::uuid::text, true);
select is((select count(*) from admin_open_reports()), 0::bigint, 'a client gets an empty queue');
select set_config('app.user_id', '', true);
select is((select count(*) from admin_open_reports()), 0::bigint, 'no actor gets an empty queue');

-- Who may decide.
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'no actor cannot decide');
select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'support cannot decide');
select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'finance cannot decide');
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'a client cannot decide');
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, '42501', null, 'a suspended user cannot decide');
select throws_ok($$ update reports set status = 'dismissed' $$, '42501', null, 'the app cannot update reports directly');
select is(has_function_privilege('jeeker_app', 'public.decide_report(uuid, text, text)', 'execute'), true, 'the app role can run it');

-- Own records.
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok($$ select public.decide_report(md5('r-filed-by-mod')::uuid, 'dismiss', null) $$, 'JK001', null, 'not a report you filed');
select throws_ok($$ select public.decide_report(md5('r-about-mod')::uuid, 'dismiss', null) $$, 'JK001', null, 'not a report about you');
select throws_ok($$ select public.decide_report(md5('r-about-mod-job')::uuid, 'dismiss', null) $$, 'JK001', null, 'not a report about your job');
select throws_ok($$ select public.decide_report(md5('nobody')::uuid, 'dismiss', null) $$, 'P0002', null, 'an unknown report is refused');
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, null, null) $$, '22023', null, 'a null decision is refused');
select throws_ok($$ select public.decide_report(md5('r-legacy')::uuid, 'dismiss', null) $$, 'JK003', null, 'a legacy closed report cannot be decided');
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'ban', null) $$, '22023', null, 'an unknown decision is refused');
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', repeat('x', 501)) $$, '22023', null, 'a long note is refused');
select is((select count(*) from audit_log where target_type = 'report'), 0::bigint, 'refusals leave no audit entry');

-- Deciding.
select is(public.decide_report(md5('r-worker')::uuid, 'action', '  Warned the worker  '), 'actioned', 'a moderator can action a report');
select is((select status::text || '/' || decided_by::text || '/' || decision_note from reports where id = md5('r-worker')::uuid),
  'actioned/' || md5('moderator')::uuid::text || '/Warned the worker', 'the decision, the decider and the trimmed note are stored');
select isnt((select decided_at from reports where id = md5('r-worker')::uuid), null, 'the time is stored');
select is(public.decide_report(md5('r-worker')::uuid, 'action', null), 'actioned', 'the same decider repeating the outcome is accepted');
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'dismiss', null) $$, 'JK003', null, 'a different outcome is refused');
select is((select count(*) from admin_open_reports() where id = md5('r-worker')::uuid), 0::bigint, 'a decided report leaves the queue');

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select details from audit_log where action = 'report.action' and target_id = md5('r-worker')::uuid),
  '{"reason": "Warned the worker"}'::jsonb, 'the decision is audited with the note');
select is((select actor_id from audit_log where action = 'report.action' and target_id = md5('r-worker')::uuid), md5('moderator')::uuid,
  'the audit entry names the caller');
select is((select count(*) from audit_log where target_type = 'report'), 1::bigint, 'a repeat leaves no second entry');
select throws_ok($$ select public.decide_report(md5('r-worker')::uuid, 'action', null) $$, 'JK003', null, 'another decider cannot repeat a decision');
select is(public.decide_report(md5('r-job')::uuid, 'dismiss', null), 'dismissed', 'a super admin can dismiss a report');
select is(public.decide_report(md5('r-job')::uuid, 'dismiss', null), 'dismissed', 'the same decider repeating dismiss is accepted');
select is((select details from audit_log where action = 'report.dismiss' and target_id = md5('r-job')::uuid), '{}'::jsonb,
  'no note, no details');
select is((select count(*) from audit_log where target_type = 'report'), 2::bigint, 'each decision left one entry');

reset role;
select throws_ok($$ update reports set decided_by = md5('moderator')::uuid where id = md5('r-stranger-a')::uuid $$,
  '23514', null, 'decided_by and decided_at are set together');

reset role;
select is(has_function_privilege('public', 'public.decide_report(uuid, text, text)', 'execute'), false, 'public cannot run decide_report');
select is(has_function_privilege('public', 'public.admin_open_reports()', 'execute'), false, 'public cannot run the queue');

select * from finish();
rollback;

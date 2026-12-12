begin;
select plan(22);
\ir core_access_fixture.sql

update users set suspended_at = now() where id = md5('finance')::uuid;
set local role jeeker_app;
select set_config('app.system', 'off', true);
select set_config('app.user_id', md5('client')::uuid::text, true);

select lives_ok($$insert into reports (reporter_id, target_user_id, reason)
  values (md5('client')::uuid, md5('worker')::uuid, 'harassment')$$, 'reporter can insert a user report');
select lives_ok($$insert into reports (reporter_id, target_job_id, reason)
  values (md5('client')::uuid, md5('other-job')::uuid, 'unsafe')$$, 'reporter can insert a job report');
select is((select count(*) from reports where status = 'open'), 2::bigint, 'reporter sees their own open reports');
select throws_ok($$insert into reports (reporter_id, target_user_id, reason)
  values (md5('worker')::uuid, md5('stranger')::uuid, 'unsafe')$$, '42501', null, 'cannot impersonate another reporter');
select throws_ok($$insert into reports (reporter_id, target_user_id, reason)
  values (md5('client')::uuid, md5('worker')::uuid, 'unsafe')$$, '23505', null, 'duplicate open user report is rejected');
select throws_ok($$insert into reports (reporter_id, target_job_id, reason)
  values (md5('client')::uuid, md5('other-job')::uuid, 'unsafe')$$, '23505', null, 'duplicate open job report is rejected');
select throws_ok($$insert into reports (reporter_id, target_user_id, target_job_id, reason)
  values (md5('client')::uuid, md5('worker')::uuid, md5('other-job')::uuid, 'unsafe')$$, '23514', null, 'only one target is allowed');
select throws_ok($$insert into reports (reporter_id, target_user_id, reason, details)
  values (md5('client')::uuid, md5('stranger')::uuid, 'other', repeat('x', 501))$$, '23514', null, 'details have a 500-character maximum');
select throws_ok($$insert into reports (reporter_id, target_user_id, reason, status)
  values (md5('client')::uuid, md5('stranger')::uuid, 'unsafe', 'closed')$$, '42501', null, 'app inserts cannot set status');
select throws_ok($$insert into reports (reporter_id, target_user_id, reason)
  values (md5('client')::uuid, md5('client')::uuid, 'unsafe')$$, '23514', null, 'cannot report oneself');
select throws_ok($$insert into reports (reporter_id, target_job_id, reason)
  values (md5('client')::uuid, md5('open-job')::uuid, 'unsafe')$$, '42501', null, 'cannot report own job');
select throws_ok($$update reports set status = 'closed'$$, '42501', null, 'app cannot update reports');
select throws_ok($$delete from reports$$, '42501', null, 'app cannot delete reports');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select is((select count(*) from reports), 0::bigint, 'the target cannot read someone else’s reports');
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok($$insert into reports (reporter_id, target_user_id, reason)
  values (md5('suspended')::uuid, md5('worker')::uuid, 'unsafe')$$, '42501', null, 'suspended actor cannot insert');
select set_config('app.user_id', '', true);
select is((select count(*) from reports), 0::bigint, 'missing actor cannot read reports');
select throws_ok($$insert into reports (reporter_id, target_user_id, reason)
  values (md5('client')::uuid, md5('stranger')::uuid, 'unsafe')$$, '42501', null, 'missing actor cannot insert');
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select count(*) from reports), 0::bigint, 'suspended admin cannot read other reports');
select set_config('app.user_id', md5('support')::uuid::text, true);
select is((select count(*) from reports where status = 'open'), 2::bigint, 'active support admin sees open reports');

select set_config('app.user_id', md5('moderator')::uuid::text, true);
select is((select count(*) from reports), 2::bigint, 'active moderator sees reports');
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from reports), 2::bigint, 'active super admin sees reports');
reset role;
update users set suspended_at = null where id = md5('finance')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('finance')::uuid::text, true);
select is((select count(*) from reports), 2::bigint, 'active finance admin sees reports');

select * from finish();
rollback;

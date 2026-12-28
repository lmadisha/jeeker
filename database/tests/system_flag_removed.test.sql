begin;
select plan(22);
\ir core_access_fixture.sql

-- One row each, so that "no rows" below can fail.
insert into messages (application_id, sender_id, body)
values (md5('open-job-application')::uuid, md5('client')::uuid, 'Hello');
insert into offering_media (offering_id, file_path, kind)
values (md5('worker-offering')::uuid, 'test/photo.jpg', 'photo');
insert into device_tokens (user_id, token, platform)
values (md5('stranger')::uuid, 'other-token', 'ios');

set local role jeeker_app;
set local app.system = 'on';

-- Without an actor the old flag shows and changes nothing.
set local app.user_id = '';
select is_empty($$ select id from users $$, 'the flag shows no users');
select is_empty($$ select id from jobs $$, 'the flag shows no jobs');
select is_empty($$ select id from offerings $$, 'the flag shows no offerings');
select is_empty($$ select id from messages $$, 'the flag shows no messages');
select is_empty($$ select id from offering_media $$, 'the flag shows no media');
select is_empty($$ select token from device_tokens $$, 'the flag shows no devices');
select is_empty($$ select * from public.current_api_actor() $$, 'the flag names no actor');
select is_empty($$
  with job as (update jobs set status = 'cancelled' where id = md5('open-job')::uuid returning id),
  person as (update users set first_name = 'Forged' where id = md5('client')::uuid returning id)
  select id from job union all select id from person
$$, 'the flag alone changes no job and no profile');

-- With an actor the flag adds nothing to their rights.
select set_config('app.user_id', md5('worker')::uuid::text, true);
select results_eq($$ select actor_id, is_system from public.current_api_actor() $$,
  $$ values (md5('worker')::uuid, false) $$, 'the actor stays the worker and is not the system');
select throws_ok($$ update users set admin_level = 'super_admin' where id = md5('worker')::uuid $$,
  '42501', null, 'the flag cannot make an admin');
select throws_ok($$ update users set payout_recipient = 'forged' where id = md5('worker')::uuid $$,
  '42501', null, 'the flag cannot set a payout token');
select throws_ok($$ update users set id_verified = true where id = md5('worker')::uuid $$,
  '42501', null, 'the flag cannot verify an identity');
select throws_ok($$ update users set suspended_at = now() where id = md5('worker')::uuid $$,
  '42501', null, 'the flag cannot suspend');
select throws_ok($$ insert into users (phone) values ('test:forged') $$,
  '42501', null, 'the flag cannot create an account');
select throws_ok($$ update offerings set jobs_completed = 9, rating_avg = 5, cancellations = 0
  where id = md5('worker-offering')::uuid $$, '42501', null, 'the flag cannot set offering statistics');
select throws_ok($$ update offerings set category_id = md5('extra-category')::uuid where id = md5('worker-offering')::uuid $$,
  '42501', null, 'a worker cannot take a rating along to another category');
select is_empty($$
  with job as (update jobs set status = 'cancelled' where id = md5('open-job')::uuid returning id),
  person as (update users set first_name = 'Forged' where id = md5('client')::uuid returning id)
  select id from job union all select id from person
$$, 'the flag changes no job and no profile of another account');

select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ update jobs set category_id = md5('extra-category')::uuid where id = md5('open-job')::uuid $$,
  '42501', null, 'the flag cannot change the category of a job');

select hasnt_function('public', 'user_private_fields', array['uuid'], 'the system reader of private fields is gone');

-- Who may run what. account_session_user() is for its owner only.
select is_empty($$
  select role, fn from unnest(array['jeeker_app', 'jeeker_readonly']) role
  cross join unnest(array['sign_in_by_phone(text)', 'sign_in_by_email(text)', 'create_account_session(uuid,text)',
    'begin_account_erasure(text,text,boolean)', 'pending_account_erasures()', 'finish_account_erasure(uuid)',
    'account_session_user(text)']) fn
  where has_function_privilege(role, 'public.' || fn, 'EXECUTE')
  union all
  select 'jeeker_system', 'account_session_user(text)'
  where has_function_privilege('jeeker_system', 'public.account_session_user(text)', 'EXECUTE')
$$, 'no request role runs a system function');
select is_empty($$
  select fn from unnest(array['sign_in_by_phone(text)', 'sign_in_by_email(text)', 'create_account_session(uuid,text)',
    'begin_account_erasure(text,text,boolean)', 'pending_account_erasures()', 'finish_account_erasure(uuid)']) fn
  where not has_function_privilege('jeeker_system', 'public.' || fn, 'EXECUTE')
$$, 'the system role runs its functions');
select is_empty($$
  select role, fn from unnest(array['jeeker_app', 'jeeker_readonly', 'jeeker_system']) role
  cross join unnest(array['account_for_session(text)', 'my_application_jobs()', 'release_device_token(text)']) fn
  where has_function_privilege(role, 'public.' || fn, 'EXECUTE') <> (role = 'jeeker_app')
$$, 'only the API role runs the request functions');

select * from finish();
rollback;

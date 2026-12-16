begin;
select plan(15);
\ir core_access_fixture.sql

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);

select lives_ok($$
  insert into user_settings (user_id, notifications) values (md5('client')::uuid, '{"message":false,"payment":false,"cancellation":false}')
$$, 'the owner can create their settings');
select results_eq($$ select language from user_settings $$, $$ values ('en'::text) $$, 'the owner can read their language');
select lives_ok($$ update user_settings set notifications = notifications || '{"hire":true}' $$, 'the owner can update settings');
select throws_ok($$ update user_settings set notifications = '{"message":"false"}' $$,
  '23514', null, 'notification choices must be booleans');
select throws_ok($$ update user_settings set notifications = '{"unknown":false}' $$,
  '23514', null, 'notification choices must use known kinds');
select throws_ok($$ update user_settings set language = 'fr' $$,
  '23514', null, 'language must be supported');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select is_empty($$ select user_id from user_settings $$, 'another user cannot read the settings row');
select is_empty($$ update user_settings set language = 'en' returning user_id $$, 'another user cannot update the settings row');
select throws_ok($$ insert into user_settings (user_id) values (md5('stranger')::uuid) $$,
  '42501', null, 'another user cannot create the settings row');
select is(notice_enabled(md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid, '{}'),
  false, 'an authorized notification can check whether that particular notice is disabled');

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is(notice_enabled(md5('client')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid, '{}'),
  true, 'an unrelated caller cannot determine the choice');

set local role jeeker_system;
select throws_ok($$ select user_id from user_settings $$, '42501', null, 'the system role cannot read settings rows');
select is(notice_enabled(md5('client')::uuid, 'payment', '/bookings/' || md5('funded-job-booking')::uuid, '{}'),
  true, 'payment is delivered even when a stored preference is false');
select is(notice_enabled(md5('client')::uuid, 'cancellation', '/bookings/' || md5('funded-job-booking')::uuid, '{}'),
  true, 'cancellation is delivered even when a stored preference is false');
select is(notice_enabled(md5('worker')::uuid, 'message', '/chats/' || md5('open-job-application')::uuid, '{}'),
  true, 'system delivery defaults to enabled for existing users without settings');

select * from finish();
rollback;

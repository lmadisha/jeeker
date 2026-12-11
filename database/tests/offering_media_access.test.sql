begin;
select plan(15);
\ir core_access_fixture.sql

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select lives_ok(
  $$ insert into offering_media (id, offering_id, file_path, kind)
     values (md5('offering-photo')::uuid, md5('worker-offering')::uuid, 'test/photo.jpg', 'photo') $$,
  'the owner can add media'
);
select isnt_empty(
  $$ select 1 from offering_media where id = md5('offering-photo')::uuid $$,
  'the owner can see their media'
);
select throws_ok(
  $$ insert into offering_media (offering_id, file_path, kind)
     values (md5('worker-offering')::uuid, 'test/sound.mp3', 'audio') $$,
  '23514', null, 'the kind must be photo or clip'
);
select throws_ok(
  $$ update offering_media set thumb_path = 'test/poster.jpg' where id = md5('offering-photo')::uuid $$,
  '42501', null, 'the API role has no update grant'
);

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select throws_ok(
  $$ insert into offering_media (offering_id, file_path, kind)
     values (md5('worker-offering')::uuid, 'test/stranger.mp4', 'clip') $$,
  '42501', null, 'another worker cannot add media to the offering'
);
select is_empty(
  $$ delete from offering_media where id = md5('offering-photo')::uuid returning id $$,
  'another worker cannot remove the media'
);

select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from offering_media where id = md5('offering-photo')::uuid $$,
  'an active client can browse media'
);
select throws_ok(
  $$ insert into offering_media (offering_id, file_path, kind)
     values (md5('worker-offering')::uuid, 'test/client.jpg', 'photo') $$,
  '42501', null, 'a client cannot add media'
);
select is_empty(
  $$ delete from offering_media where id = md5('offering-photo')::uuid returning id $$,
  'a client cannot remove media'
);

set local app.user_id = '';
select is_empty($$ select 1 from offering_media $$, 'an anonymous actor cannot browse media');
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ delete from offering_media where id = md5('offering-photo')::uuid returning id $$,
  'the owner can remove their media'
);

set local app.user_id = '';
set local app.system = 'on';
select lives_ok(
  $$ insert into offering_media (id, offering_id, file_path, kind)
     values (md5('offering-clip')::uuid, md5('suspended-offering')::uuid, 'test/clip.mp4', 'clip') $$,
  'the system can add media'
);
set local app.system = 'off';
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select isnt_empty(
  $$ select 1 from offering_media where id = md5('offering-clip')::uuid $$,
  'a suspended owner can see their own media'
);
select throws_ok(
  $$ insert into offering_media (offering_id, file_path, kind)
     values (md5('suspended-offering')::uuid, 'test/suspended.jpg', 'photo') $$,
  '42501', null, 'a suspended owner cannot add media'
);
set local app.user_id = '';
set local app.system = 'on';
select isnt_empty(
  $$ delete from offering_media where id = md5('offering-clip')::uuid returning id $$,
  'the system can see and remove media'
);

select * from finish();
rollback;

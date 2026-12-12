begin;
select plan(28);
\ir core_access_fixture.sql

update users set id_verified = true where id in (
  md5('client')::uuid, md5('worker')::uuid, md5('stranger')::uuid, md5('suspended')::uuid
);

-- Funded fixtures already have a verified hold. Use the normal completion path.
update bookings set status = 'marked_done', marked_done_at = now()
where id in (md5('funded-job-booking')::uuid, md5('suspended-booking')::uuid);
select public.release_booking(md5('funded-job-booking')::uuid);
select public.release_booking(md5('suspended-booking')::uuid);
select is((select review_window_ends_at from bookings where id = md5('funded-job-booking')::uuid),
  now() + interval '14 days', 'completion opens a 14-day review window');
update bookings set review_window_ends_at = now() where id = md5('suspended-booking')::uuid;

set local role jeeker_app;
select set_config('app.system', 'off', true);
select is((select count(*) from reviews), 0::bigint, 'no actor sees no reviews');
select set_config('app.user_id', md5('client')::uuid::text, true);

select throws_ok(
  $$select public.submit_review(md5('disputed-job-booking')::uuid, 5, null)$$,
  'P1902', 'not_reviewable', 'incomplete booking is not reviewable');
select throws_ok(
  $$select public.submit_review(md5('suspended-booking')::uuid, 5, null)$$,
  'P1902', 'not_reviewable', 'the deadline itself is outside the window');
select throws_ok(
  $$select public.submit_review(md5('funded-job-booking')::uuid, 0, null)$$,
  '23514', 'invalid_stars', 'zero stars are rejected');
select throws_ok(
  $$select public.submit_review(md5('funded-job-booking')::uuid, 99999, null)$$,
  '23514', 'invalid_stars', 'out-of-range stars are rejected before the smallint cast');
select throws_ok(
  $$select public.submit_review(md5('funded-job-booking')::uuid, 5, repeat('x', 501))$$,
  '23514', null, 'comments cannot exceed 500 characters');
select is((public.submit_review(md5('funded-job-booking')::uuid, 5, 'Good work')).visible,
  false, 'first submission is hidden');
select is((select count(*) from reviews where not visible), 1::bigint, 'the author can read their own hidden review');
select is((select count(*) from published_reviews), 0::bigint, 'profiles and aggregates cannot read the hidden review');
select throws_ok(
  $$select public.submit_review(md5('funded-job-booking')::uuid, 1, null)$$,
  'P1903', 'already_reviewed', 'cannot review twice');
select throws_ok($$insert into reviews default values$$, '42501', null, 'no direct inserts');
select throws_ok($$update reviews set visible = true$$, '42501', null, 'no direct updates');
select throws_ok($$delete from reviews$$, '42501', null, 'no direct deletes');
select throws_ok($$select public.publish_reviews(md5('funded-job-booking')::uuid)$$,
  '42501', null, 'the app cannot publish directly');

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is((select count(*) from reviews), 0::bigint, 'stranger cannot read hidden reviews');
select throws_ok(
  $$select public.submit_review(md5('funded-job-booking')::uuid, 5, null)$$,
  'P1901', 'not_found', 'a stranger cannot review');
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok(
  $$select public.submit_review(md5('suspended-booking')::uuid, 5, null)$$,
  '42501', 'permission_denied', 'a suspended party cannot review');

reset role;
update users set id_verified = false where id = md5('worker')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$select public.submit_review(md5('funded-job-booking')::uuid, 4, null)$$,
  '42501', 'permission_denied', 'an unverified party cannot review');
reset role;
update users set id_verified = true where id = md5('worker')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('worker')::uuid::text, true);
select is((select count(*) from reviews), 0::bigint, 'subject cannot read a hidden review about them');
select is((public.submit_review(md5('funded-job-booking')::uuid, 4, null)).visible,
  true, 'second submission publishes both');
select is((select count(*) from reviews where visible), 2::bigint, 'both reviews are visible');
select is((select rating_avg from offerings where id = md5('worker-offering')::uuid),
  5.00::numeric, 'worker offering rating uses only the review of the worker');
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is((select count(*) from published_reviews), 2::bigint, 'published reviews are readable by signed-in strangers');
select is((select count(*) from reviews), 2::bigint, 'signed-in strangers can read published base rows');

select is((select avg(stars) from published_reviews where subject_role = 'client' and subject_id = md5('client')::uuid),
  4::numeric, 'the client average uses the published client review');
select set_config('app.user_id', '', true);
select is((select count(*) from reviews), 0::bigint, 'published reviews require a signed-in actor');
select is((select count(*) from published_reviews), 0::bigint, 'profile review reads require a signed-in actor');

select * from finish();
rollback;

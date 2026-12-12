begin;
select plan(7);
\ir core_access_fixture.sql

update users set id_verified = true where id in (md5('client')::uuid, md5('worker')::uuid);
update bookings set status = 'marked_done', marked_done_at = now() where id = md5('funded-job-booking')::uuid;
select public.release_booking(md5('funded-job-booking')::uuid);

-- A lone review by the client, about the worker.
insert into reviews (booking_id, author_id, subject_id, category_id, stars, comment)
select b.id, b.client_id, b.worker_id, j.category_id, 4, 'Lone review'
from bookings b join jobs j on j.id = b.job_id where b.id = md5('funded-job-booking')::uuid;

select public.close_review_windows();
select is((select count(*) from reviews where visible and booking_id = md5('funded-job-booking')::uuid), 0::bigint, 'a lone review inside the window stays hidden');

update bookings set review_window_ends_at = now() - interval '1 minute' where id = md5('funded-job-booking')::uuid;
select public.close_review_windows();
select is((select count(*) from reviews where visible and booking_id = md5('funded-job-booking')::uuid), 1::bigint, 'after the window closes the lone review is published');
select is((select rating_avg from offerings where id = md5('worker-offering')::uuid), 4.00::numeric,
  'the worker rating uses the published review in its category');

set local role jeeker_app;
select set_config('app.system', 'off', true);
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is((select author_first_name from published_reviews where subject_id = md5('worker')::uuid),
  (select first_name from users where id = md5('client')::uuid), 'a published review carries its author first name');
select throws_ok($$select public.close_review_windows()$$, '42501', null, 'the app cannot run the sweep');
reset role;

update offerings set rating_avg = 1 where id = md5('worker-offering')::uuid;
select public.close_review_windows();
select is((select rating_avg from offerings where id = md5('worker-offering')::uuid), 1.00::numeric,
  'a booking with nothing left to publish is untouched');

select * from skip('pg_cron is absent', 1) where to_regclass('cron.job') is null;
select format($test$
  select is((select schedule from cron.job where jobname = 'close-review-windows' and active),
    '17 * * * *', 'review windows close hourly at minute 17');
$test$) where to_regclass('cron.job') is not null
\gexec
select * from finish();
rollback;

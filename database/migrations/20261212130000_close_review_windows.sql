-- migrate:up
-- S-10 shows who wrote each review: add the author's first name to the published view.
-- New columns go last, so create or replace keeps the existing grant.
create or replace view public.published_reviews with (security_barrier = true) as
  select r.id, r.subject_id, r.category_id, r.stars, r.comment, r.created_at,
         case when r.subject_id = b.worker_id then 'worker' else 'client' end as subject_role,
         u.first_name as author_first_name
  from public.reviews r
  join public.bookings b on b.id = r.booking_id
  join public.users u on u.id = r.author_id
  where r.visible and exists (
    select 1 from public.current_api_actor() a where a.actor_id is not null
  );

-- Publishes lone reviews once their booking's review window has closed (FR-19).
-- Scheduled hourly in the database, like release_due_bookings, so no scheduler identity is needed.
create function public.close_review_windows() returns void
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  due_id uuid;
begin
  for due_id in
    select b.id from public.bookings b
    where b.status = 'completed' and b.review_window_ends_at <= now()
      and exists (select 1 from public.reviews r where r.booking_id = b.id and not r.visible)
    order by b.review_window_ends_at, b.id
    for update of b skip locked
  loop
    begin
      perform public.publish_reviews(due_id);
    exception when others then
      raise warning 'closing review window failed for booking %: %', due_id, sqlerrm;
    end;
  end loop;
end
$$;
revoke execute on function public.close_review_windows() from public;
-- Keeps the hourly sweep cheap: only unpublished reviews are indexed.
create index reviews_hidden on public.reviews (booking_id) where not visible;

do $$
begin
  -- An admin installs pg_cron and grants schema usage (database/roles/roles.sql).
  if exists (select from pg_extension where extname = 'pg_cron')
    and has_schema_privilege(to_regnamespace('cron'), 'usage') then
    perform cron.schedule('close-review-windows', '17 * * * *', 'select public.close_review_windows()');
  else
    raise notice 'Skipping review window scheduling: pg_cron is absent or cron schema usage is unavailable';
  end if;
end
$$;

-- migrate:down
do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron')
    and has_schema_privilege(to_regnamespace('cron'), 'usage') then
    perform cron.unschedule(jobid) from cron.job
    where jobname = 'close-review-windows' and username = current_user;
  else
    raise notice 'Skipping review window unscheduling: pg_cron is absent or cron schema usage is unavailable';
  end if;
end
$$;
drop index public.reviews_hidden;
drop function public.close_review_windows();
drop view public.published_reviews;
create view public.published_reviews with (security_barrier = true) as
  select r.id, r.subject_id, r.category_id, r.stars, r.comment, r.created_at,
         case when r.subject_id = b.worker_id then 'worker' else 'client' end as subject_role
  from public.reviews r join public.bookings b on b.id = r.booking_id
  where r.visible and exists (
    select 1 from public.current_api_actor() a where a.actor_id is not null
  );
grant select on public.published_reviews to jeeker_app;

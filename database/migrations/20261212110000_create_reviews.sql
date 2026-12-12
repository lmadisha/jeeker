-- migrate:up
-- Keep these defaults in sync with REVIEW_WINDOW_DAYS and REVIEW_COMMENT_MAX_CHARS.
alter table public.money_config
  add column review_window_days integer not null default 14 check (review_window_days > 0);

create function public.set_booking_review_window() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if new.status = 'completed' and old.status <> 'completed' then
    new.review_window_ends_at := now() + make_interval(days => (
      select review_window_days from public.money_config
    ));
  end if;
  return new;
end
$$;
revoke execute on function public.set_booking_review_window() from public;

-- Must fire after bookings_guard_update: triggers on one event fire in name order, and
-- "bookings_set..." sorts after "bookings_guard...". The guard validates the status change
-- and rejects illegal ones first, so the window is only opened for a transition it accepted.
create trigger bookings_set_review_window before update of status on public.bookings
  for each row execute function public.set_booking_review_window();

-- Deliberate: bookings already completed get a fresh review window from the day of this
-- migration, not one counted from their completion.
update public.bookings
set review_window_ends_at = now() + make_interval(days => (select review_window_days from public.money_config))
where status = 'completed' and review_window_ends_at is null;

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id),
  author_id uuid not null references public.users (id),
  subject_id uuid not null references public.users (id),
  category_id uuid not null references public.categories (id),
  stars smallint not null check (stars between 1 and 5),
  comment text check (comment is null or length(comment) <= 500),
  visible boolean not null default false,
  created_at timestamptz not null default now(),
  unique (booking_id, author_id)
);

-- unique (booking_id, author_id) already serves lookups by booking_id.
create index reviews_subject on public.reviews (subject_id, category_id, created_at desc) where visible;
create index reviews_author on public.reviews (author_id);

alter table public.reviews enable row level security;
grant select on public.reviews to jeeker_app;
create policy reviews_select on public.reviews for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id is not null and (reviews.visible or reviews.author_id = a.actor_id)
  ));

-- The view owner can read the booking role even when bookings RLS hides the booking.
-- Expose only published reviews and only in a signed-in context.
create view public.published_reviews with (security_barrier = true) as
  select r.id, r.subject_id, r.category_id, r.stars, r.comment, r.created_at,
         case when r.subject_id = b.worker_id then 'worker' else 'client' end as subject_role
  from public.reviews r join public.bookings b on b.id = r.booking_id
  where r.visible and exists (
    select 1 from public.current_api_actor() a where a.actor_id is not null
  );
grant select on public.published_reviews to jeeker_app;

create function public.publish_reviews(booking_id uuid) returns void
language plpgsql
set search_path = pg_catalog
as $$
declare
  worker uuid;
  category uuid;
begin
  select b.worker_id, j.category_id into strict worker, category
  from public.bookings b join public.jobs j on j.id = b.job_id
  where b.id = $1;

  -- Serialise publications for the same offering, including across different bookings.
  perform 1 from public.offerings o where o.worker_id = worker and o.category_id = category for update;

  update public.reviews r set visible = true where r.booking_id = $1;

  update public.offerings o set rating_avg = (
    select avg(r.stars) from public.reviews r join public.bookings b on b.id = r.booking_id
    where r.visible and r.subject_id = worker and r.category_id = category and r.subject_id = b.worker_id
  )
  where o.worker_id = worker and o.category_id = category;
end
$$;
revoke execute on function public.publish_reviews(uuid) from public;

create function public.submit_review(booking_id uuid, stars integer, comment text) returns public.reviews
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  booking public.bookings;
  actor record;
  result public.reviews;
begin
  select a.*, u.id_verified into actor from public.current_api_actor() a
  join public.users u on u.id = a.actor_id;
  if actor.actor_id is null or not actor.is_active or not actor.id_verified
     or not (actor.is_client or actor.is_worker) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if $2 is null or $2 not between 1 and 5 then
    raise exception 'invalid_stars' using errcode = '23514';
  end if;

  select * into booking from public.bookings b where b.id = $1 for update;
  if not found or actor.actor_id not in (booking.client_id, booking.worker_id) then
    raise exception 'not_found' using errcode = 'P1901';
  end if;
  if booking.status <> 'completed' or booking.review_window_ends_at is null
     or clock_timestamp() >= booking.review_window_ends_at then
    raise exception 'not_reviewable' using errcode = 'P1902';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = $1 and r.author_id = actor.actor_id) then
    raise exception 'already_reviewed' using errcode = 'P1903';
  end if;

  insert into public.reviews (booking_id, author_id, subject_id, category_id, stars, comment)
  select booking.id, actor.actor_id,
         case when actor.actor_id = booking.client_id then booking.worker_id else booking.client_id end,
         j.category_id, $2, $3
  from public.jobs j where j.id = booking.job_id
  returning * into result;

  if (select count(*) from public.reviews r where r.booking_id = $1) = 2 then
    perform public.publish_reviews($1);
    result.visible := true;
  end if;
  return result;
end
$$;
revoke execute on function public.submit_review(uuid, integer, text) from public;
grant execute on function public.submit_review(uuid, integer, text) to jeeker_app;

-- migrate:down
drop function public.submit_review(uuid, integer, text);
drop function public.publish_reviews(uuid);
drop view public.published_reviews;
update public.offerings o set rating_avg = null
where exists (
  select 1 from public.reviews r join public.bookings b on b.id = r.booking_id
  where r.visible and r.subject_id = o.worker_id and r.category_id = o.category_id and r.subject_id = b.worker_id
);
drop table public.reviews;
drop trigger bookings_set_review_window on public.bookings;
drop function public.set_booking_review_window();
update public.bookings set review_window_ends_at = null where review_window_ends_at is not null;
alter table public.money_config drop column review_window_days;

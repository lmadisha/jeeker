-- migrate:up
create unique index bookings_one_live_per_job on public.bookings (job_id)
where status not in ('cancelled', 'refunded');

-- migrate:down
drop index public.bookings_one_live_per_job;

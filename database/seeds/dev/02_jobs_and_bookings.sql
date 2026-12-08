insert into public.offerings (id, worker_id, category_id, rate_cents, base_location)
select '50000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002',
       id, 20000, 'SRID=4326;POINT(18.42 -33.92)'
from public.categories
where name = 'Placeholder: Event setup'
on conflict (id) do nothing;

insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents)
select '50000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000001',
       id, 'Demo event setup', 'Set out tables for a fictional event.', now() + interval '7 days',
       'SRID=4326;POINT(18.42 -33.92)', 'Demo venue (fictional)', 20000
from public.categories
where name = 'Placeholder: Event setup'
on conflict (id) do nothing;

insert into public.applications (id, job_id, worker_id, offering_id, note)
values ('50000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000004',
        '50000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000003',
        'Synthetic application for local testing.')
on conflict (id) do nothing;

-- The fee is a fixed fixture amount in cents. The booking is awaiting payment.
insert into public.bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
                             currency, original_starts_at)
select '50000000-0000-4000-8000-000000000006', job.id, application.id, job.client_id, application.worker_id,
       job.price_cents, 3000, job.currency, job.starts_at
from public.jobs as job
join public.applications as application on application.job_id = job.id
where application.id = '50000000-0000-4000-8000-000000000005'
on conflict (id) do nothing;

-- Include inside a transaction, before switching to jeeker_app.
insert into users (id, phone, first_name, surname, date_of_birth, is_client, is_worker)
select md5(actor)::uuid, 'test:' || actor, actor, 'Fixture', '1990-01-01', client, worker
from (values
  ('client', true, false), ('worker', false, true),
  ('stranger', true, true), ('suspended', true, true)
) as actors(actor, client, worker);

insert into users (id, phone, first_name, surname, date_of_birth, admin_level)
select md5(level::text)::uuid, 'test:' || level, level::text, 'Fixture', '1990-01-01', level
from unnest(enum_range(null::admin_level)) as admins(level);

update users set suspended_at = now() where id = md5('suspended')::uuid;

insert into categories (id, name)
values (md5('category')::uuid, 'Access test category'),
       (md5('extra-category')::uuid, 'Second access test category');
update categories set needs_review = true where id = md5('extra-category')::uuid;

insert into offerings (id, worker_id, category_id, base_location)
select md5(actor || '-offering')::uuid, md5(actor)::uuid, md5('category')::uuid,
       'SRID=4326;POINT(18.42 -33.92)'
from (values ('worker'), ('suspended')) as actors(actor);

insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
select md5(job)::uuid, md5(client)::uuid, md5('category')::uuid, job, 'Fixture', now(),
       'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, status::job_status
from (values
  ('open-job', 'client', 'open'), ('funded-job', 'client', 'filled'),
  ('refunded-job', 'client', 'filled'), ('closed-job', 'client', 'in_review'),
  ('suspended-job', 'suspended', 'open'), ('other-job', 'stranger', 'open'),
  ('fresh-job', 'client', 'open'), ('vacant-job', 'client', 'open'), ('paused-job', 'client', 'open'),
  ('disputed-job', 'client', 'filled'), ('cancel-job', 'client', 'filled'), ('suspended-booking-job', 'client', 'filled')
) as jobs(job, client, status);

update jobs set accepting_applications = false where id = md5('paused-job')::uuid;

insert into applications (id, job_id, worker_id, offering_id)
select md5(job || '-application')::uuid, md5(job)::uuid,
       md5('worker')::uuid, md5('worker-offering')::uuid
from (values ('funded-job'), ('refunded-job'), ('open-job'), ('other-job'), ('disputed-job'), ('cancel-job')) as jobs(job);

insert into bookings (
  id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency,
  status, funded_at, original_starts_at
)
select md5(job || '-booking')::uuid, md5(job)::uuid, md5(job || '-application')::uuid,
       md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR',
       status::booking_status, case when status <> 'awaiting_payment' then now() end, now()
from (values ('funded-job', 'awaiting_payment'), ('refunded-job', 'refunded'), ('disputed-job', 'disputed'), ('cancel-job', 'awaiting_payment')) as jobs(job, status);

insert into applications (id, job_id, worker_id, offering_id)
values (md5('suspended-application')::uuid, md5('suspended-booking-job')::uuid,
        md5('suspended')::uuid, md5('suspended-offering')::uuid);

insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
                      currency, status, funded_at, original_starts_at)
values (md5('suspended-booking')::uuid, md5('suspended-booking-job')::uuid,
        md5('suspended-application')::uuid, md5('client')::uuid, md5('suspended')::uuid,
        10000, 1500, 'ZAR', 'awaiting_payment', null, now());

insert into ledger_entries (id, booking_id, type, amount_cents, currency, provider_event_id)
select md5(case when id = md5('funded-job-booking')::uuid then 'hold' else id::text end)::uuid,
       id, 'hold', price_cents + fee_cents, currency, 'fixture-hold-' || id
from bookings
where id in (md5('funded-job-booking')::uuid, md5('cancel-job-booking')::uuid, md5('suspended-booking')::uuid);

update bookings set status = 'funded', funded_at = now()
where id in (md5('funded-job-booking')::uuid, md5('cancel-job-booking')::uuid, md5('suspended-booking')::uuid);

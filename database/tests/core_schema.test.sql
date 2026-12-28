begin;
select plan(27);

select has_table('public', 'users', 'users exists');
select has_table('public', 'categories', 'categories exists');
select has_table('public', 'offerings', 'offerings exists');
select has_table('public', 'jobs', 'jobs exists');
select has_table('public', 'applications', 'applications exists');
select has_table('public', 'bookings', 'bookings exists');
select has_table('public', 'ledger_entries', 'ledger_entries exists');

select col_type_is('public', 'offerings', 'rate_cents', 'bigint', 'offering rates use integer cents');
select col_type_is('public', 'jobs', 'price_cents', 'bigint', 'job prices use integer cents');
select col_type_is('public', 'bookings', 'price_cents', 'bigint', 'booking prices use integer cents');
select col_type_is('public', 'bookings', 'fee_cents', 'bigint', 'booking fees use integer cents');
select col_type_is('public', 'ledger_entries', 'amount_cents', 'bigint', 'ledger amounts use integer cents');
select col_type_is('public', 'jobs', 'location', 'geography(Point,4326)', 'jobs use geographic points');
select col_type_is('public', 'offerings', 'base_location', 'geography(Point,4326)', 'offerings use geographic points');
select col_type_is('public', 'jobs', 'public_location', 'geography(Point,4326)', 'jobs have a public point');
select col_type_is('public', 'offerings', 'public_base_location', 'geography(Point,4326)', 'offerings have a public base');

select has_index('public', 'jobs', 'jobs_open_location', 'open jobs can be searched by location');
select matches(pg_get_indexdef('public.jobs_open_location'::regclass), 'gist \(public_location\)', 'by their public point');
select has_index('public', 'jobs', 'jobs_open_category', 'open jobs can be listed by category');
select has_index('public', 'offerings', 'offerings_location', 'offerings can be searched by location');
select matches(pg_get_indexdef('public.offerings_location'::regclass), 'gist \(public_base_location\)', 'by their public base');
select has_index('public', 'applications', 'applications_job', 'applications can be listed by job');
select has_index('public', 'bookings', 'bookings_client', 'bookings can be listed by client');
select has_index('public', 'bookings', 'bookings_worker', 'bookings can be listed by worker');
select has_index('public', 'bookings', 'bookings_auto_release', 'bookings due for release can be found');

select throws_ok($$insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), -1, 0, 'ZAR', now())$$, '23514', NULL, 'negative booking price is refused');
select throws_ok($$insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 100, -1, 'ZAR', now())$$, '23514', NULL, 'negative booking fee is refused');

select * from finish();
rollback;

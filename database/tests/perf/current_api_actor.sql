-- Run with psql as an admin who can SET ROLE jeeker_app, on a disposable migrated database.
begin;

insert into users (id, phone, is_client, is_worker)
select md5('perf-user-' || n)::uuid, 'perf:user:' || n, n <> 1, n = 1
from generate_series(1, 100000) as series(n);

insert into categories (id, name)
values (md5('perf-category')::uuid, 'Actor performance test');

insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
select md5('perf-user-' || (2 + n % 99999))::uuid, md5('perf-category')::uuid,
       'Performance test job', 'Synthetic job', now(), 'SRID=4326;POINT(18.42 -33.92)',
       'Synthetic address', 10000
from generate_series(1, 100000) as series(n);

analyze users;
analyze jobs;

set local role jeeker_app;
select set_config('app.user_id', md5('perf-user-1')::uuid::text, true),
       set_config('app.system', 'off', true);

explain (analyze, buffers) select count(*) from jobs;
explain (analyze, buffers) select count(*) from users;

rollback;

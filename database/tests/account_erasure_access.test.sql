begin;
select plan(45);
\ir core_access_fixture.sql

insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, id_verified)
values (md5('erasable')::uuid, 'test:erasable', 'Private', 'Name', '1990-04-25', true, true, true);
insert into public.id_documents (user_id, storage_path)
values (md5('erasable')::uuid, 'id-documents/' || md5('erasable')::uuid || '/private-file');
insert into public.offerings (id, worker_id, category_id, base_location)
values (md5('erasable-offering')::uuid, md5('erasable')::uuid, md5('category')::uuid, 'SRID=4326;POINT(18.42 -33.92)');
insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
select md5(scenario)::uuid, md5('stranger')::uuid, md5('category')::uuid, scenario, 'Counterparty job', now(),
  'SRID=4326;POINT(18.42 -33.92)', 'Counterparty address', 10000, 'filled'
from unnest(array['own-dispute', 'other-dispute']) scenario;
insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
values (md5('erasable-open-job')::uuid, md5('erasable')::uuid, md5('category')::uuid, 'Private open job', 'Private',
  now() + interval '7 days', 'SRID=4326;POINT(18.42 -33.92)', 'Private address', 10000, 'open');
insert into public.applications (id, job_id, worker_id, offering_id)
values (md5('erasable-open-job-application')::uuid, md5('erasable-open-job')::uuid,
  md5('worker')::uuid, md5('worker-offering')::uuid);
insert into public.applications (id, job_id, worker_id, offering_id, note, status)
select md5(scenario || '-application')::uuid, md5(scenario)::uuid, md5('erasable')::uuid,
  md5('erasable-offering')::uuid, 'Private note', 'hired' from unnest(array['own-dispute', 'other-dispute']) scenario;
insert into public.bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
select md5(scenario || '-booking')::uuid, md5(scenario)::uuid, md5(scenario || '-application')::uuid,
  md5('stranger')::uuid, md5('erasable')::uuid, 10000, 1500, 'ZAR', now()
from unnest(array['own-dispute', 'other-dispute']) scenario;
insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
select md5(scenario || '-booking')::uuid, 'hold', 11500, 'ZAR', scenario || '-hold'
from unnest(array['own-dispute', 'other-dispute']) scenario;
update public.bookings set status = 'funded', funded_at = now() where worker_id = md5('erasable')::uuid;
insert into public.disputes (booking_id, raised_by, reason, evidence)
values (md5('own-dispute-booking')::uuid, md5('erasable')::uuid, 'Personal reason', '["old-proof"]'),
  (md5('other-dispute-booking')::uuid, md5('stranger')::uuid, 'Counterparty reason', '["other-proof"]');
insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
select md5(scenario || '-booking')::uuid, 'refund', 11500, 'ZAR', scenario || '-refund'
from unnest(array['own-dispute', 'other-dispute']) scenario;
update public.bookings set status = 'refunded' where worker_id = md5('erasable')::uuid;
insert into messages (application_id, sender_id, body) values
  (md5('own-dispute-application')::uuid, md5('erasable')::uuid, 'Owned private message'),
  (md5('own-dispute-application')::uuid, md5('stranger')::uuid, 'Counterparty message');

insert into public.offerings (id, worker_id, category_id, base_location)
values (md5('worker-extra-offering')::uuid, md5('worker')::uuid, md5('extra-category')::uuid, 'SRID=4326;POINT(18.42 -33.92)');
with review_jobs as (
  insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
  select md5(scenario)::uuid, md5(client)::uuid, md5(category)::uuid, scenario, 'Review fixture', now(),
    'SRID=4326;POINT(18.42 -33.92)', 'Fixture address', 10000, 'filled'
  from (values
    ('rated-erased', 'erasable', 'category'), ('rated-retained', 'stranger', 'category'),
    ('rated-hidden', 'stranger', 'category'), ('rated-sole', 'erasable', 'extra-category')
  ) as fixtures(scenario, client, category)
  returning id, title, client_id, category_id
), applications as (
  insert into public.applications (id, job_id, worker_id, offering_id, status)
  select md5(j.title || '-application')::uuid, j.id, o.worker_id, o.id, 'hired'
  from review_jobs j join public.offerings o on o.worker_id = md5('worker')::uuid and o.category_id = j.category_id
  returning id, job_id, worker_id
), bookings as (
  insert into public.bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
    currency, status, original_starts_at, review_window_ends_at)
  select md5(j.title || '-booking')::uuid, j.id, a.id, j.client_id, a.worker_id, 10000, 1500,
    'ZAR', 'completed', now(), now() + interval '14 days'
  from review_jobs j join applications a on a.job_id = j.id
  returning id, job_id, client_id, worker_id
)
insert into public.reviews (booking_id, author_id, subject_id, category_id, stars)
select b.id, b.client_id, b.worker_id, j.category_id, case j.title
    when 'rated-retained' then 2 when 'rated-hidden' then 1 else 5 end
from bookings b join review_jobs j on j.id = b.job_id
union all
select b.id, b.worker_id, b.client_id, j.category_id, 4
from bookings b join review_jobs j on j.id = b.job_id where j.title = 'rated-erased';

select public.publish_reviews(md5(scenario || '-booking')::uuid)
from unnest(array['rated-erased', 'rated-retained', 'rated-sole']) as scenario;
select is((select rating_avg from offerings where id = md5('worker-offering')::uuid), 3.50::numeric,
  'the offering rating initially includes both published worker reviews');
select is((select rating_avg from offerings where id = md5('worker-extra-offering')::uuid), 5.00::numeric,
  'the other category initially has a sole published worker review');

set local role jeeker_app;
select pg_temp.act_as(md5('erasable')::uuid::text);

select throws_ok($$ select * from public.account_sessions $$, '42501', null, 'account sessions are private');
select throws_ok($$ select * from public.account_erasures $$, '42501', null, 'account erasure records are private');
select throws_ok($$ select public.account_session_user(repeat('a', 64)) $$, '42501', null, 'normal actor cannot read a session digest');
select ok(public.account_data_open(md5('erasable')::uuid), 'an account can save its own data');
select set_config('app.system', 'on', true);
select throws_ok($$ select public.account_data_open(md5('client')::uuid) $$, 'JK007', null,
  'the old system flag does not open the data of another account');
select set_config('app.system', '', true);

set local role jeeker_system;
select ok(public.create_account_session(md5('client')::uuid, repeat('a', 64)), 'can issue a client session');
select is((select state from public.begin_account_erasure(repeat('a', 64), repeat('1', 64))), 'blocked', 'an active client booking blocks erasure');
set local role jeeker_app;
select is((select id from public.account_for_session(repeat('a', 64))), md5('client')::uuid, 'a refused erasure leaves the session valid');
set local role jeeker_system;
select ok(public.create_account_session(md5('erasable')::uuid, repeat('b', 64)), 'can issue a worker session');
set local role jeeker_app;
select pg_temp.act_as(md5('erasable')::uuid::text);
update users set email = 'erasable@example.net' where id = md5('erasable')::uuid;
select is(public.confirm_own_email('erasable@example.net'), 'verified', 'the account has a verified address before erasure');
set local role jeeker_system;
select is((select state from public.begin_account_erasure(repeat('b', 64), repeat('2', 64))), 'pending', 'settled disputed bookings do not prevent erasure');
set local role jeeker_app;
select is((select id from public.account_for_session(repeat('b', 64))), null::uuid, 'starting erasure revokes sign-in');
select ok(not public.account_data_open(md5('erasable')::uuid), 'nothing more is saved once the erasure has started');
set local role jeeker_system;
select is((select state from public.begin_account_erasure(repeat('b', 64), repeat('3', 64))), 'signed_out', 'a different request key cannot use a revoked token');

reset role;
select is_empty($$ select id from users where id = md5('erasable')::uuid
  and (email is not null or email_verified_at is not null) $$, 'erasure removes the address and verification');
select is_empty($$ select user_id from id_documents where user_id = md5('erasable')::uuid $$, 'document metadata is removed');
select is_empty($$ select id from users where id = md5('erasable')::uuid and (first_name is not null or phone = 'test:erasable') $$, 'the tombstone retains no name or sign-in identifier');
select is((select count(*) from ledger_entries where id = md5('hold')::uuid), 1::bigint, 'the ledger is preserved');
select is((select count(*) from ledger_entries where booking_id = md5('own-dispute-booking')::uuid), 2::bigint, 'settled ledger tied to erased account remains');
select is_empty($$ select id from reviews where author_id = md5('erasable')::uuid $$, 'remove reviews authored by the erased account');
select is((select count(*) from reviews where visible and subject_id = md5('erasable')::uuid), 1::bigint,
  'retain the published review authored by the counterparty');
select is((select rating_avg from offerings where id = md5('worker-offering')::uuid), 2.00::numeric,
  'recompute the offering rating from remaining published worker reviews');
select is((select rating_avg from offerings where id = md5('worker-extra-offering')::uuid), null::numeric,
  'clear the category rating when erasing its sole published worker review');
select results_eq($$ select title, status::text from jobs where client_id = md5('erasable')::uuid order by status::text $$,
  $$ values ('Erased'::text, 'cancelled'::text), ('Erased', 'filled'), ('Erased', 'filled') $$,
  'erasure scrubs every owned job and cancels only open ones');
select is((select status::text from applications where id = md5('erasable-open-job-application')::uuid),
  'withdrawn', 'erasing the client withdraws pending applications to their open job');
select is_empty($$ select id from jobs where client_id = md5('erasable')::uuid and (address <> '' or description <> '') $$,
  'owned job text and address are scrubbed');
select results_eq($$ select reason, evidence from disputes where booking_id = md5('own-dispute-booking')::uuid $$,
  $$ values ('Account data erased'::text, '[]'::jsonb) $$, 'the erasing actor’s dispute content is scrubbed');
select results_eq($$ select reason, evidence from disputes where booking_id = md5('other-dispute-booking')::uuid $$,
  $$ values ('Counterparty reason'::text, '["other-proof"]'::jsonb) $$, 'counterparty dispute content remains');
select results_eq($$ select body from messages where application_id = md5('own-dispute-application')::uuid $$,
  $$ values ('Counterparty message'::text) $$, 'remove authored messages only');
select is_empty($$ select note from applications where worker_id = md5('erasable')::uuid and note is not null $$,
  'application notes authored by the actor are scrubbed');
insert into users (id, phone)
select md5('queue' || n)::uuid, 'test:queue' || n from generate_series(1, 26) n;
insert into account_erasures (user_id, session_digest, request_digest, started_at)
select md5('queue' || n)::uuid, md5('queue' || n) || md5('session' || n), repeat('f', 64),
  now() - interval '1 hour' + make_interval(secs => n) from generate_series(1, 26) n;

set local role jeeker_system;
select is((select count(*) from pending_account_erasures()), 25::bigint, 'recovery claims a bounded batch');
select ok(exists (select 1 from pending_account_erasures() where account_id = md5('queue26')::uuid),
  'an unattempted account is visited despite an older retained batch');
select lives_ok($$ select finish_account_erasure(md5('erasable')::uuid) $$, 'successful storage verification can complete the receipt');
select is((select state from begin_account_erasure(repeat('b', 64), repeat('2', 64), false)), 'deleted',
  'the old bearer and original key can only replay confirmed deletion');
select ok(not public.create_account_session(md5('erasable')::uuid, repeat('c', 64)), 'an erased account gets no session');
select ok(not public.create_account_session(md5('unknown')::uuid, repeat('d', 64)), 'an unknown account gets no session');
reset role;
update account_sessions set expires_at = now() - interval '1 second' where digest = repeat('a', 64);
set local role jeeker_app;
select is((select id from public.account_for_session(repeat('a', 64))), null::uuid, 'an expired session has no account');
reset role;

-- A late payment that is not paid back yet is open money of the client, and of nobody else (#218).
insert into users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, id_verified)
values (md5('late-client')::uuid, 'test:late-client', 'Private', 'Name', '1990-04-25', true, false, true),
  (md5('late-worker')::uuid, 'test:late-worker', 'Private', 'Name', '1990-04-25', false, true, true);
insert into offerings (id, worker_id, category_id, base_location)
values (md5('late-offering')::uuid, md5('late-worker')::uuid, md5('category')::uuid, 'SRID=4326;POINT(18.42 -33.92)');
insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
values (md5('late-job')::uuid, md5('late-client')::uuid, md5('category')::uuid, 'late', 'x', now(), 'SRID=4326;POINT(18.42 -33.92)', 'x', 10000, 'cancelled');
insert into applications (id, job_id, worker_id, offering_id, status)
values (md5('late-app')::uuid, md5('late-job')::uuid, md5('late-worker')::uuid, md5('late-offering')::uuid, 'pending');
set local session_replication_role = replica;
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
values (md5('late-booking')::uuid, md5('late-job')::uuid, md5('late-app')::uuid, md5('late-client')::uuid, md5('late-worker')::uuid, 10000, 1500, 'ZAR', 'cancelled', now());
set local session_replication_role = origin;
set local role jeeker_system;
insert into unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason)
values ('late-1', md5('late-booking')::uuid::text, md5('late-booking')::uuid, 11500, 'ZAR', 'not_payable');
select ok(public.create_account_session(md5('late-client')::uuid, repeat('e', 64)), 'client with a late payment signs in');
select is((select state from public.begin_account_erasure(repeat('e', 64), repeat('3', 64))), 'blocked', 'pending late payment blocks the deletion');
select ok(public.create_account_session(md5('late-worker')::uuid, repeat('f', 64)), 'the worker of that booking signs in');
select is((select state from public.begin_account_erasure(repeat('f', 64), repeat('4', 64))), 'pending', 'the late payment does not block the worker');
update unmatched_charges set status = 'failed', attempts = 8, last_error = 'refund_provider_error';
select is((select state from public.begin_account_erasure(repeat('e', 64), repeat('3', 64))), 'blocked', 'failed late payment blocks it too');
reset role;
update unmatched_charges set status = 'sent', provider_operation_id = 'r-1', last_error = null;
set local role jeeker_system;
select is((select state from public.begin_account_erasure(repeat('e', 64), repeat('3', 64))), 'pending', 'once it is paid back the deletion starts');

select * from finish();
rollback;

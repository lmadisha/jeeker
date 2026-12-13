begin;
select plan(21);
\ir core_access_fixture.sql

select is((select auto_release_hours from money_config), 48, 'configured release window matches AUTO_RELEASE_HOURS');
insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
select md5('future-job')::uuid, client_id, category_id, 'Future job', description,
       now() + interval '1 day', location, address, price_cents, status
from jobs where id = md5('funded-job')::uuid;
insert into applications (id, job_id, worker_id, offering_id)
values (md5('future-app')::uuid, md5('future-job')::uuid, md5('worker')::uuid, md5('worker-offering')::uuid);
insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency,
                      status, funded_at, original_starts_at)
values (md5('future-booking')::uuid, md5('future-job')::uuid, md5('future-app')::uuid,
        md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR',
        'awaiting_payment', null, now() + interval '1 day');
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('future-booking')::uuid, 'hold', 11500, 'ZAR', 'proof-test-future-hold');
update bookings set status = 'funded', funded_at = now() where id = md5('future-booking')::uuid;

set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'marked_done', marked_done_at = now() where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'client cannot mark done'
);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'client', 'image/jpeg', 4) $$,
  '42501', null, 'client cannot upload'
);

-- Exercise the insert policy in isolation. The surrounding transaction rolls this DDL back.
reset role;
alter table booking_proof_photos disable trigger booking_proof_photos_guard_insert;
set local role jeeker_app;
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'client-policy', 'image/jpeg', 4) $$,
  '42501', 'new row violates row-level security policy for table "booking_proof_photos"',
  'the insert policy independently refuses the client'
);
reset role;
alter table booking_proof_photos enable trigger booking_proof_photos_guard_insert;

insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
values (md5('suspended-booking')::uuid, md5('suspended')::uuid, 'suspended-existing', 'image/jpeg', 4);
set local role jeeker_app;
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('suspended-booking')::uuid, md5('suspended')::uuid, 'suspended-new', 'image/jpeg', 4) $$,
  '42501', null, 'suspended worker cannot add proof to their funded booking'
);
select is_empty($$ select id from booking_proof_photos $$, 'suspended worker cannot read their existing proof');
reset role;
delete from booking_proof_photos where object_path = 'suspended-existing';
set local role jeeker_app;

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ update bookings set status = 'marked_done', marked_done_at = now() where id = md5('funded-job-booking')::uuid returning id $$,
  'stranger cannot mark done'
);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('stranger')::uuid, 'stranger', 'image/jpeg', 4) $$,
  '42501', null, 'stranger cannot upload'
);

select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'marked_done', marked_done_at = now() where id = md5('future-booking')::uuid $$,
  '42501', null, 'worker cannot mark done before the job starts'
);
select throws_ok(
  $$ update bookings set status = 'marked_done', marked_done_at = now() where id = md5('disputed-job-booking')::uuid $$,
  '42501', null, 'worker cannot mark a disputed booking done'
);
select throws_ok(
  $$ update bookings set auto_release_at = now() where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'app cannot set the deadline independently'
);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'wrong-uploader', 'image/jpeg', 4) $$,
  '42501', null, 'worker cannot claim someone else uploaded the photo'
);
select lives_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     select md5('funded-job-booking')::uuid, md5('worker')::uuid, 'photo-' || n, 'image/jpeg', 4 from generate_series(1, 5) n $$,
  'worker can upload up to five photos while funded'
);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('worker')::uuid, 'sixth', 'image/jpeg', 4) $$,
  '23514', null, 'sixth photo is refused'
);
select results_eq(
  $$ update bookings set status = 'marked_done', marked_done_at = now(), auto_release_at = now()
     where id = md5('funded-job-booking')::uuid returning auto_release_at - marked_done_at $$,
  $$ values (interval '48 hours') $$,
  'worker marks done and database overwrites the supplied deadline'
);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('worker')::uuid, 'after-done', 'image/jpeg', 4) $$,
  '42501', null, 'worker cannot upload after marking done'
);
select is((select count(*) from booking_proof_photos), 5::bigint, 'worker can read proof');
select ok(
  not has_table_privilege('jeeker_app', 'booking_proof_photos', 'UPDATE')
  and not has_table_privilege('jeeker_app', 'booking_proof_photos', 'DELETE'),
  'app cannot modify or delete proof'
);

select set_config('app.user_id', md5('client')::uuid::text, true);
select is((select count(*) from booking_proof_photos), 5::bigint, 'client can read proof');
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty($$ select id from booking_proof_photos $$, 'stranger cannot read proof');

reset role;
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('funded-job-booking')::uuid, 'release', 10000, 'ZAR', 'proof-test-release'),
       (md5('funded-job-booking')::uuid, 'fee', 1500, 'ZAR', 'proof-test-fee');
update bookings set status = 'completed' where id = md5('funded-job-booking')::uuid;
set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
     values (md5('funded-job-booking')::uuid, md5('worker')::uuid, 'after-completion', 'image/jpeg', 4) $$,
  '42501', null, 'worker cannot upload to a completed booking'
);

select * from finish();
rollback;

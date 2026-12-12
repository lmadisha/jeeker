begin;
select plan(55);
\ir core_access_fixture.sql

select has_index('public', 'bookings', 'bookings_one_live_per_job', 'one-live-booking index exists');

insert into offerings (id, worker_id, category_id, base_location)
values (md5('stranger-offering')::uuid, md5('stranger')::uuid, md5('category')::uuid,
        'SRID=4326;POINT(18.42 -33.92)');
insert into applications (id, job_id, worker_id, offering_id)
values (md5('open-job-second-application')::uuid, md5('open-job')::uuid,
        md5('stranger')::uuid, md5('stranger-offering')::uuid);

update jobs set price_cents = 10010 where id = md5('fresh-job')::uuid;
insert into applications (id, job_id, worker_id, offering_id)
values (md5('fresh-job-application')::uuid, md5('fresh-job')::uuid,
        md5('worker')::uuid, md5('worker-offering')::uuid);

set local role jeeker_app;

-- SELECT
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select isnt_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'worker can see the booking for their party or case role'
);
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select isnt_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'client can see the booking for their party or case role'
);
set local app.system = 'off';
select set_config('app.user_id', md5('support')::uuid::text, true);
select isnt_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'support can see the booking for their party or case role'
);
set local app.system = 'off';
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select isnt_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'moderator can see the booking for their party or case role'
);
set local app.system = 'off';
select set_config('app.user_id', md5('finance')::uuid::text, true);
select isnt_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'finance can see the booking for their party or case role'
);
set local app.system = 'off';
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select isnt_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'super_admin can see the booking for their party or case role'
);
set local app.system = 'off';
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ select 1 from bookings where id = md5('funded-job-booking')::uuid $$,
  'a stranger cannot see the booking'
);

-- INSERT
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ insert into bookings (
       id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
       currency, status, funded_at, original_starts_at
     ) values (
       md5('open-job-booking')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
       md5('worker')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'awaiting_payment', null, now()
     ) $$,
  '42501', null, 'a worker cannot insert a booking'
);
set local app.system = 'off';
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ insert into bookings (
       id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
       currency, status, funded_at, original_starts_at
     ) values (
       md5('open-job-booking')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
       md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'funded', null, now()
     ) $$,
  '23514', null, 'a client cannot insert a funded booking'
);
select throws_ok(
  $$ insert into bookings (
       id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
       currency, status, funded_at, original_starts_at
     ) values (
       md5('open-job-booking')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
       md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'awaiting_payment', now(), now()
     ) $$,
  '42501', null, 'a client cannot insert a funded timestamp'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('other-job')::uuid, md5('other-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 1500, 'ZAR', now()) $$,
  '42501', null, 'a client cannot book another client job'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('other-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 1500, 'ZAR', now()) $$,
  '42501', null, 'the application must match the job'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('stranger')::uuid, 10000, 1500, 'ZAR', now()) $$,
  '42501', null, 'the application must match the booking worker'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 1, 1500, 'ZAR', now()) $$,
  '42501', null, 'the booking price must match the job'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 1500, 'USD', now()) $$,
  '42501', null, 'the booking currency must match the job'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at, auto_release_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 1500, 'ZAR', now(), now()) $$,
  '42501', null, 'a client cannot insert a release deadline'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 1499, 'ZAR', now()) $$,
  '23514', null, 'a client cannot insert a booking with a fee that is too low'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 1501, 'ZAR', now()) $$,
  '23514', null, 'a client cannot insert a booking with a fee that is too high'
);
select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10000, 0, 'ZAR', now()) $$,
  '23514', null, 'a client cannot omit a positive fee'
);
select lives_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('fresh-job')::uuid, md5('fresh-job-application')::uuid, md5('client')::uuid,
             md5('worker')::uuid, 10010, 1502, 'ZAR', now()) $$,
  'the booking fee rounds a half-cent up'
);
select lives_ok(
  $$ insert into bookings (
       id, job_id, application_id, client_id, worker_id, price_cents, fee_cents,
       currency, status, funded_at, original_starts_at
     ) values (
       md5('open-job-booking')::uuid, md5('open-job')::uuid, md5('open-job-application')::uuid,
       md5('client')::uuid, md5('worker')::uuid, 10000, 1500, 'ZAR', 'awaiting_payment', null, now()
     ) $$,
  'the hiring client can insert an unpaid booking'
);

select throws_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-second-application')::uuid, md5('client')::uuid,
             md5('stranger')::uuid, 10000, 1500, 'ZAR', now()) $$,
  '23505', null, 'a second pending applicant cannot be hired while the first booking is live'
);

-- UPDATE
select throws_ok(
  $$ update bookings set status = 'disputed' where id = md5('open-job-booking')::uuid $$,
  '42501', null, 'a client cannot dispute an awaiting-payment booking'
);
select throws_ok(
  $$ update bookings set status = 'cancelled' where id = md5('cancel-job-booking')::uuid $$,
  '42501', null, 'a client cannot cancel a funded booking directly'
);
select throws_ok(
  $$ update bookings set expires_at = now() where id = md5('open-job-booking')::uuid $$,
  '42501', null, 'a client cannot set the expiry'
);
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid returning id $$,
  '42501', null, 'a party cannot set funded status'
);
select throws_ok(
  $$ update bookings set funded_at = now() where id = md5('open-job-booking')::uuid returning id $$,
  '42501', null, 'a party cannot set a funded timestamp'
);
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a worker cannot mark a booking completed'
);
select throws_ok(
  $$ update bookings set auto_release_at = now() where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a party cannot set the release deadline'
);
select throws_ok(
  $$ update bookings set review_window_ends_at = now() where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a party cannot set the review deadline'
);
select throws_ok(
  $$ update bookings set status = 'marked_done' where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'marking done requires a marked-done timestamp'
);
select isnt_empty(
  $$ update bookings set status = 'marked_done', marked_done_at = now() where id = md5('funded-job-booking')::uuid returning id $$,
  'the worker on the booking can mark it done'
);
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a worker cannot confirm a marked-done booking'
);
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a client cannot complete a marked-done booking directly'
);
select isnt_empty(
  $$ update bookings set status = status where id = md5('funded-job-booking')::uuid returning id $$,
  'a party can leave the booking status and deadlines unchanged'
);
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'disputed' where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a party cannot dispute without a dispute row (funded-job-booking)'
);
select lives_ok(
  $$ insert into disputes (booking_id, raised_by, reason)
    values (md5('funded-job-booking')::uuid, md5('worker')::uuid, 'A valid reason') $$,
  'the worker can dispute through a dispute row'
);
select throws_ok(
  $$ update bookings set status = 'marked_done', marked_done_at = now()
     where id = md5('funded-job-booking')::uuid $$,
  '42501', null, 'a worker cannot mark a disputed booking done'
);
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select is_empty(
  $$ update bookings set status = 'marked_done', marked_done_at = now()
     where id = md5('suspended-booking')::uuid returning id $$,
  'a suspended worker cannot mark their booking done'
);
set local app.system = 'off';
select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is_empty(
  $$ update bookings set expires_at = now() where id = md5('open-job-booking')::uuid returning id $$,
  'a stranger cannot update a booking'
);
set local app.system = 'off';
select set_config('app.user_id', md5('support')::uuid::text, true);
select is_empty(
  $$ update bookings set expires_at = now() where id = md5('open-job-booking')::uuid returning id $$,
  'case read access does not allow support to update'
);
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('disputed-job-booking')::uuid $$,
  '42501', null, 'a party cannot resolve a dispute'
);
select throws_ok(
  $$ update bookings set status = 'disputed' where id = md5('suspended-booking')::uuid $$,
  '42501', null, 'a party cannot dispute without a dispute row (suspended-booking)'
);
set local app.system = 'off';
select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'refunded' where id = md5('disputed-job-booking')::uuid $$,
  '42501', null, 'finance cannot refund a disputed booking directly'
);
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('disputed-job-booking')::uuid $$,
  '42501', null, 'finance cannot complete a disputed booking directly'
);
select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'completed' where id = md5('disputed-job-booking')::uuid $$,
  '42501', null, 'a super admin cannot complete a disputed booking directly'
);
select throws_ok(
  $$ update bookings set status = 'refunded' where id = md5('disputed-job-booking')::uuid $$,
  '42501', null, 'a super admin cannot refund a disputed booking directly'
);
select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'funded' where id = md5('open-job-booking')::uuid returning id $$,
  '42501', null, 'finance cannot set funded status'
);
set local role jeeker_system;
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('open-job-booking')::uuid, 'hold', 11500, 'ZAR', 'open-job-hold');
select isnt_empty(
  $$ update bookings set status = 'funded', funded_at = now() where id = md5('open-job-booking')::uuid returning id $$,
  'system can fund a booking with a verified hold'
);
set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok(
  $$ update bookings set status = 'marked_done', marked_done_at = now() - interval '1 hour'
     where id = md5('open-job-booking')::uuid $$,
  '42501', null, 'a worker cannot backdate the marked-done timestamp'
);
select throws_ok(
  $$ update bookings set status = 'refunded' where id = md5('cancel-job-booking')::uuid $$,
  '42501', null, 'a party cannot set refunded status'
);
select throws_ok(
  $$ update bookings set status = 'cancelled' where id = md5('cancel-job-booking')::uuid $$,
  '42501', null, 'a worker cannot cancel a funded booking directly'
);
select throws_ok(
  $$ update bookings set status = 'disputed' where id = md5('cancel-job-booking')::uuid $$,
  '42501', null, 'a party cannot dispute without a dispute row (cancel-job-booking)'
);

set local role jeeker_system;
insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
values (md5('open-job-booking')::uuid, 'refund', 11500, 'ZAR', 'open-job-refund');
update bookings set status = 'cancelled' where id = md5('open-job-booking')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('client')::uuid::text, true);
select lives_ok(
  $$ insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
     values (md5('open-job')::uuid, md5('open-job-second-application')::uuid, md5('client')::uuid,
             md5('stranger')::uuid, 10000, 1500, 'ZAR', now()) $$,
  'the client can hire a different pending applicant after cancellation'
);

select * from finish();
rollback;

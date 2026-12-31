begin;
select plan(3);

-- Jeeker enables RLS on protected tables. The migrator owns them and
-- intentionally bypasses RLS for migrations and owner-defined helpers.
select set_eq(
  $$ select c.relname::text
     from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p', 'f')
       and not c.relrowsecurity $$,
  $$ values
       ('categories'::text),  -- Reference catalogue with no personal or money data.
       ('schema_migrations'), -- dbmate version bookkeeping.
       ('spatial_ref_sys')    -- PostGIS coordinate-system reference data.
  $$,
  'public tables outside the reference and bookkeeping allow-list have RLS enabled'
);

select set_eq(
  $$ select c.relname::text
     from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p', 'f')
       and c.relrowsecurity
       and not exists (select 1 from pg_policy p where p.polrelid = c.oid) $$,
  $$ values ('money_config'::text), ('account_sessions'), ('account_erasures'), ('auth_identities') $$,
  'each RLS table has a policy or is explicitly deny-all'
);

-- This list must equal pg_policies, so a new policy fails until it is added here.
-- It does not prove the named suite exercises the policy: adding a line is a promise,
-- checked in review, that the named *_access.test.sql has a behavioural assertion for it.
-- Use bag equality so stale entries, missing entries and duplicates all fail.
select bag_eq(
  $$ select tablename::text, policyname::text from pg_policies where schemaname = 'public' $$,
  $$ values
       -- actor_proof_access.test.sql
       ('api_actor_key'::text, 'api_actor_key_system_select'::text),
       -- applications_access.test.sql
       ('applications', 'applications_api_insert'),
       ('applications', 'applications_api_select'),
       ('applications', 'applications_api_update'),
       ('applications', 'applications_system_select'),
       ('applications', 'applications_system_update'),
       -- audit_log_access.test.sql
       ('audit_log', 'audit_log_staff_insert'),
       ('audit_log', 'audit_log_super_admin_select'),
       -- blocks_access.test.sql
       ('blocks', 'blocks_actor_delete'),
       ('blocks', 'blocks_actor_insert'),
       ('blocks', 'blocks_actor_select'),
       -- booking_proof_photos_access.test.sql
       ('booking_proof_photos', 'booking_proof_photos_insert'),
       ('booking_proof_photos', 'booking_proof_photos_select'),
       -- booking_refunds_access.test.sql
       ('booking_refunds', 'booking_refunds_party_select'),
       ('booking_refunds', 'booking_refunds_system_insert'),
       ('booking_refunds', 'booking_refunds_system_select'),
       ('booking_refunds', 'booking_refunds_system_update'),
       ('jobs', 'jobs_system_release'),
       ('offerings', 'offerings_system_select'),
       ('offerings', 'offerings_system_update'),
       ('payouts', 'payouts_system_insert'),
       -- booking_release_access.test.sql
       ('payouts', 'payouts_system_select'),
       ('payouts', 'payouts_system_update'),
       -- bookings_access.test.sql
       ('bookings', 'bookings_api_insert'),
       ('bookings', 'bookings_api_select'),
       ('bookings', 'bookings_api_update'),
       ('bookings', 'bookings_system_select'),
       ('bookings', 'bookings_system_update'),
       -- certificate_decision_access.test.sql
       ('notifications', 'notifications_api_insert_certificate'),
       -- certificates_access.test.sql
       ('category_requirements', 'category_requirements_active_actor_read'),
       ('certificates', 'certificates_moderator_select'),
       ('certificates', 'certificates_moderator_update'),
       ('certificates', 'certificates_owner_insert'),
       ('certificates', 'certificates_owner_select'),
       -- device_tokens_access.test.sql
       ('device_tokens', 'device_tokens_api_delete'),
       ('device_tokens', 'device_tokens_api_insert'),
       ('device_tokens', 'device_tokens_api_select'),
       ('device_tokens', 'device_tokens_api_update'),
       ('device_tokens', 'device_tokens_system_delete'),
       ('device_tokens', 'device_tokens_system_select'),
       -- disputes_access.test.sql
       ('disputes', 'disputes_party_insert'),
       ('disputes', 'disputes_party_select'),
       ('disputes', 'disputes_system_select'),
       -- email_outbox_access.test.sql
       ('email_outbox', 'email_outbox_system_select'),
       ('email_outbox', 'email_outbox_system_update'),
       -- id_documents_access.test.sql
       ('id_documents', 'id_documents_moderator_select'),
       ('id_documents', 'id_documents_moderator_update'),
       ('id_documents', 'id_documents_owner_insert'),
       ('id_documents', 'id_documents_owner_select'),
       -- job_review_access.test.sql
       ('notifications', 'notifications_api_insert_job_review'),
       -- jobs_access.test.sql
       ('jobs', 'jobs_api_insert'),
       ('jobs', 'jobs_api_select'),
       ('jobs', 'jobs_api_update'),
       -- ledger_entries_access.test.sql
       ('ledger_entries', 'ledger_entries_api_select'),
       ('ledger_entries', 'ledger_entries_system_insert'),
       ('ledger_entries', 'ledger_entries_system_select'),
       -- messages_access.test.sql
       ('messages', 'messages_api_insert'),
       ('messages', 'messages_api_select'),
       -- user_settings_access.test.sql
       ('user_settings', 'user_settings_owner_select'),
       ('user_settings', 'user_settings_owner_insert'),
       ('user_settings', 'user_settings_owner_update'),
       -- notifications_access.test.sql
       ('notifications', 'notifications_api_insert'),
       ('notifications', 'notifications_api_select'),
       ('notifications', 'notifications_api_update'),
       ('notifications', 'notifications_system_insert'),
       -- offering_media_access.test.sql
       ('offering_media', 'offering_media_api_delete'),
       ('offering_media', 'offering_media_api_insert'),
       ('offering_media', 'offering_media_api_select'),
       -- offerings_access.test.sql
       ('offerings', 'offerings_api_insert'),
       ('offerings', 'offerings_api_select'),
       ('offerings', 'offerings_api_update'),
       -- payout_accounts_access.test.sql
       ('payout_accounts', 'payout_accounts_worker_insert'),
       ('payout_accounts', 'payout_accounts_worker_select'),
       ('payout_accounts', 'payout_accounts_worker_update'),
       -- reconciliation_access.test.sql
       ('reconciliation_differences', 'reconciliation_differences_staff_select'),
       ('reconciliation_differences', 'reconciliation_differences_system'),
       ('reconciliation_runs', 'reconciliation_runs_staff_select'),
       ('reconciliation_runs', 'reconciliation_runs_system'),
       -- reports_access.test.sql
       ('reports', 'reports_actor_insert'),
       ('reports', 'reports_actor_select'),
       -- reviews_access.test.sql
       ('reviews', 'reviews_select'),
       -- sign_in_attempts_access.test.sql
       ('sign_in_attempts', 'sign_in_attempts_system'),
       -- support_requests_access.test.sql
       ('support_requests', 'support_requests_owner_insert'),
       ('support_requests', 'support_requests_owner_select'),
       ('support_requests', 'support_requests_staff_select'),
       -- unmatched_charges_access.test.sql
       ('unmatched_charges', 'unmatched_charges_system_insert'),
       ('unmatched_charges', 'unmatched_charges_system_select'),
       ('unmatched_charges', 'unmatched_charges_system_update'),
       -- system_role_access.test.sql
       ('jobs', 'jobs_system_select'),
       ('jobs', 'jobs_system_update'),
       -- users_access.test.sql
       ('users', 'users_api_select'),
       ('users', 'users_api_update'),

       -- users_email_access.test.sql
       ('users', 'users_system_select')
  $$,
  'the public policy catalog matches the behavioural test inventory'
);

select * from finish();
rollback;

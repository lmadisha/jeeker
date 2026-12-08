-- migrate:up
-- PostGIS is created by database/roles/roles.sql (it needs the admin user).
-- This migration only checks that it is there, so a missing extension fails early.
create extension if not exists postgis;

-- migrate:down
-- Left empty on purpose. The extension belongs to the database, not to this migration.

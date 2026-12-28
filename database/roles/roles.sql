-- Creates the four database roles and the PostGIS extension.
-- Run once per database, as the provider's admin user.
-- The passwords below are for local development only. In AWS or GCP, create the
-- roles with real secrets from the secret manager and do not run this file as is.

do $$
begin
  if not exists (select from pg_roles where rolname = 'jeeker_migrator') then
    create role jeeker_migrator login password 'dev_only_change_me';
  end if;
  if not exists (select from pg_roles where rolname = 'jeeker_app') then
    create role jeeker_app login password 'dev_only_change_me';
  end if;
  if not exists (select from pg_roles where rolname = 'jeeker_system') then
    create role jeeker_system login password 'dev_only_change_me';
  end if;
  if not exists (select from pg_roles where rolname = 'jeeker_readonly') then
    create role jeeker_readonly login password 'dev_only_change_me';
  end if;
end
$$;

-- PostGIS needs the admin role on a managed service.
create extension if not exists postgis;

-- The migrator owns the structure. Runtime table grants are defined by migrations.
grant connect on database jeeker_dev to jeeker_migrator, jeeker_app, jeeker_system, jeeker_readonly;
grant usage, create on schema public to jeeker_migrator;
grant usage on schema public to jeeker_app, jeeker_system, jeeker_readonly;

-- The app and the readonly role may read PostGIS functions and spatial_ref_sys.
grant select on spatial_ref_sys to jeeker_app, jeeker_readonly;

-- Nobody makes temporary objects. On a shared connection they would stay for the next request, and a type made
-- there could run its code in a function that has the rights of the owner (#403).
do $$ begin execute format('revoke temporary on database %I from public', current_database()); end $$;

-- pg_cron needs the admin to install it. The migrator owns and runs Jeeker's jobs.
do $$
begin
  if current_database() = current_setting('cron.database_name', true)
    and exists (select from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    grant usage on schema cron to jeeker_migrator;
    grant select, delete on cron.job_run_details to jeeker_migrator;
  end if;
end
$$;

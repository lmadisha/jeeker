-- migrate:up
create table public.user_settings (
  user_id uuid primary key references public.users(id) on delete cascade,
  language text not null default 'en',
  notifications jsonb not null default '{}',
  -- Keep these lists in sync with SUPPORTED_LANGUAGES and notifications_kind_check.
  constraint user_settings_language_supported check (language in ('en')),
  constraint user_settings_notifications_known_booleans check (
    case when jsonb_typeof(notifications) = 'object' then notifications - array[
      'application', 'hire', 'payment', 'message', 'cancellation',
      'id_document_approved', 'id_document_rejected',
      'certificate_approved', 'certificate_rejected', 'job_released', 'job_removed'
    ] = '{}'::jsonb
    and not jsonb_path_exists(notifications, '$.* ? (@.type() != "boolean")')
    else false end
  )
);

alter table public.user_settings enable row level security;
grant select, insert on public.user_settings to jeeker_app;
grant update (language, notifications) on public.user_settings to jeeker_app;

create policy user_settings_owner_select on public.user_settings for select to jeeker_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
create policy user_settings_owner_insert on public.user_settings for insert to jeeker_app
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
create policy user_settings_owner_update on public.user_settings for update to jeeker_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Delivery can read one decision for an authorized notice. Runtime roles cannot
-- read the recipient's settings row. Unauthorised inserts still hit the notice RLS.
create function public.notice_enabled(p_user uuid, p_kind text, p_path text, p_params jsonb)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select case
    when p_kind in ('payment', 'cancellation') then true
    when coalesce(nullif(current_setting('role', true), 'none'), session_user::text) = 'jeeker_system'
      or public.can_notify(p_user, p_kind, p_path)
      or public.can_notify_id_document(p_user, p_kind, p_path, p_params)
      or public.can_notify_certificate(p_user, p_kind, p_path, p_params)
      or public.can_notify_job_review(p_user, p_kind, p_path, p_params)
    then coalesce((select (s.notifications ->> p_kind)::boolean from public.user_settings s where s.user_id = p_user), true)
    else true
  end
$$;
revoke all on function public.notice_enabled(uuid, text, text, jsonb) from public;
grant execute on function public.notice_enabled(uuid, text, text, jsonb) to jeeker_app, jeeker_system;

-- migrate:down
drop function public.notice_enabled(uuid, text, text, jsonb);
drop table public.user_settings;

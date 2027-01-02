-- migrate:up
set local lock_timeout = '5s';

-- SHA-256 of the session that registered this phone. Null: registered before this column, or with a test sign-in.
alter table public.device_tokens add column session_digest text;
grant update (session_digest) on public.device_tokens to jeeker_app;

-- Checked when a notice is sent, so it holds however a session ended, also after its 30 days.
create function public.device_tokens_to_notify(p_user_id uuid) returns setof text
language sql stable security definer rows 5 set search_path = pg_catalog, pg_temp as $$
  select d.token from public.device_tokens d
  where d.user_id = p_user_id and (d.session_digest is null or exists (
    select 1 from public.account_sessions s
    where s.digest = d.session_digest and s.user_id = d.user_id and s.expires_at > now()))
$$;
revoke all on function public.device_tokens_to_notify(uuid) from public;
grant execute on function public.device_tokens_to_notify(uuid) to jeeker_system;

-- migrate:down
set local lock_timeout = '5s';
drop function public.device_tokens_to_notify(uuid);
alter table public.device_tokens drop column session_digest;

-- migrate:up

create table public.device_tokens (
  user_id     uuid not null references public.users (id) on delete cascade,
  token       text not null check (length(token) between 1 and 200),
  platform    text not null check (platform in ('android', 'ios')),
  updated_at  timestamptz not null default now(),
  primary key (user_id, token)
);

-- One installation has one account, including when two requests claim it concurrently.
create unique index device_tokens_token_key on public.device_tokens (token);

grant select, insert, delete on public.device_tokens to jeeker_app;
grant update (platform, updated_at) on public.device_tokens to jeeker_app;
alter table public.device_tokens enable row level security;

create policy device_tokens_api_select on public.device_tokens for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = device_tokens.user_id
  ));

create policy device_tokens_api_insert on public.device_tokens for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.actor_id = device_tokens.user_id
  ));

create policy device_tokens_api_update on public.device_tokens for update to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.actor_id = device_tokens.user_id
  ))
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.actor_id = device_tokens.user_id
  ));

create policy device_tokens_api_delete on public.device_tokens for delete to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.actor_id = device_tokens.user_id
  ));

-- migrate:down

drop table public.device_tokens;

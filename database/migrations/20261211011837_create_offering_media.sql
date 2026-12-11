-- migrate:up

create table public.offering_media (
  id           uuid primary key default gen_random_uuid(),
  offering_id  uuid not null references public.offerings (id) on delete cascade,
  file_path    text not null,
  thumb_path   text,
  kind         text not null check (kind in ('photo', 'clip')),
  created_at   timestamptz not null default now()
);

create index offering_media_offering_id on public.offering_media (offering_id);

grant select, insert, delete on public.offering_media to jeeker_app;
alter table public.offering_media enable row level security;

create policy offering_media_api_select on public.offering_media for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or a.is_active or exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    )
  ));

create policy offering_media_api_insert on public.offering_media for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    ))
  ));

create policy offering_media_api_delete on public.offering_media for delete to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.is_system or (a.is_active and a.is_worker and exists (
      select 1 from public.offerings o
      where o.id = offering_media.offering_id and o.worker_id = a.actor_id
    ))
  ));

-- migrate:down

drop table public.offering_media;

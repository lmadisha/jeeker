-- migrate:up
create table public.category_requirements (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default statement_timestamp()
);

create index category_requirements_by_category on public.category_requirements (category_id);

alter table public.category_requirements enable row level security;
grant select on public.category_requirements to jeeker_app;
create policy category_requirements_active_actor_read on public.category_requirements for select to jeeker_app
  using ((select is_active from public.current_api_actor()));

create type public.certificate_status as enum ('pending', 'approved', 'rejected');

create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.users (id),
  requirement_id uuid not null references public.category_requirements (id),
  storage_path text not null,
  status public.certificate_status not null default 'pending',
  rejection_reason text,
  created_at timestamptz not null default statement_timestamp(),
  decided_at timestamptz,
  decided_by uuid references public.users (id),
  check ((decided_by is not null) = (status <> 'pending')
     and (decided_at is not null) = (status <> 'pending')),
  check (storage_path like 'certificates/' || worker_id::text || '/_%')
);

-- One current certificate per worker and requirement: a pending one, or an approved one (no replacement until expiry handling exists).
create unique index certificates_one_current on public.certificates (worker_id, requirement_id)
  where status in ('pending', 'approved');
create index certificates_latest on public.certificates (worker_id, requirement_id, created_at desc, id desc);

alter table public.certificates enable row level security;
grant select (id, worker_id, requirement_id, status, rejection_reason, created_at, decided_at, decided_by)
  on public.certificates to jeeker_app;
grant insert (worker_id, requirement_id, storage_path) on public.certificates to jeeker_app;
grant update (status, rejection_reason, decided_at, decided_by) on public.certificates to jeeker_app;

create policy certificates_owner_select on public.certificates for select to jeeker_app
  using (worker_id = (select actor_id from public.current_api_actor()));

create policy certificates_owner_insert on public.certificates for insert to jeeker_app
  with check (status = 'pending' and exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.is_worker and a.actor_id = certificates.worker_id
  ) and exists (
    select 1 from public.category_requirements r
    join public.offerings o on o.category_id = r.category_id
    where r.id = certificates.requirement_id and r.is_active and o.worker_id = certificates.worker_id
  ));

create policy certificates_moderator_select on public.certificates for select to jeeker_app
  using ((select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor()));

create policy certificates_moderator_update on public.certificates for update to jeeker_app
  using ((select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor()));

create function public.guard_certificate_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if (new.id, new.worker_id, new.requirement_id, new.storage_path, new.created_at)
    is distinct from (old.id, old.worker_id, old.requirement_id, old.storage_path, old.created_at) then
    raise exception 'Certificate submission fields are immutable' using errcode = '42501';
  end if;
  if old.status <> 'pending' or new.status = 'pending' then
    raise exception 'Only a pending certificate can be decided' using errcode = '42501';
  end if;
  if new.decided_by is null
    or new.decided_by is distinct from (select actor_id from public.current_api_actor())
    or new.decided_at is null then
    raise exception 'A certificate decision requires the current actor and a timestamp' using errcode = '42501';
  end if;
  if new.status = 'rejected' and new.rejection_reason is null then
    raise exception 'A certificate rejection requires a reason' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke execute on function public.guard_certificate_update() from public;
create trigger certificates_guard_update before update on public.certificates
  for each row execute function public.guard_certificate_update();

create function public.certificate_storage_path(certificate_id uuid) returns text
language sql stable security definer
set search_path = pg_catalog
as $$
  select c.storage_path
  from public.certificates c
  where c.id = certificate_id
    and (select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor())
$$;

revoke execute on function public.certificate_storage_path(uuid) from public;
grant execute on function public.certificate_storage_path(uuid) to jeeker_app;

-- migrate:down
drop function public.certificate_storage_path(uuid);
drop table public.certificates;
drop function public.guard_certificate_update();
drop type public.certificate_status;
drop table public.category_requirements;

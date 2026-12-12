-- migrate:up
create type public.id_document_status as enum ('pending', 'approved', 'rejected');

create table public.id_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id),
  storage_path text not null,
  status public.id_document_status not null default 'pending',
  rejection_reason text,
  created_at timestamptz not null default statement_timestamp(),
  decided_at timestamptz,
  decided_by uuid references public.users (id),
  check ((decided_by is not null) = (status <> 'pending')
     and (decided_at is not null) = (status <> 'pending')),
  check (storage_path like 'id-documents/' || user_id::text || '/%')
);

create unique index id_documents_one_pending on public.id_documents (user_id) where status = 'pending';
create index id_documents_latest on public.id_documents (user_id, created_at desc, id desc);

alter table public.id_documents enable row level security;
grant select (id, user_id, status, rejection_reason, created_at, decided_at, decided_by)
  on public.id_documents to jeeker_app;
grant insert (user_id, storage_path) on public.id_documents to jeeker_app;
grant update (status, rejection_reason, decided_at, decided_by) on public.id_documents to jeeker_app;

create policy id_documents_owner_select on public.id_documents for select to jeeker_app
  using (user_id = (select actor_id from public.current_api_actor()));

create policy id_documents_owner_insert on public.id_documents for insert to jeeker_app
  with check (status = 'pending' and exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.actor_id = id_documents.user_id
  ));

create policy id_documents_moderator_select on public.id_documents for select to jeeker_app
  using ((select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor()));

create policy id_documents_moderator_update on public.id_documents for update to jeeker_app
  using ((select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor()));

create function public.id_document_storage_path(document_id uuid) returns text
language sql stable security definer
set search_path = pg_catalog
as $$
  select d.storage_path
  from public.id_documents d
  where d.id = document_id
    and (select is_active and admin_level in ('moderator', 'super_admin') from public.current_api_actor())
$$;

revoke execute on function public.id_document_storage_path(uuid) from public;
grant execute on function public.id_document_storage_path(uuid) to jeeker_app;

create function public.guard_id_document_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if (new.id, new.user_id, new.storage_path, new.created_at)
    is distinct from (old.id, old.user_id, old.storage_path, old.created_at) then
    raise exception 'ID document submission fields are immutable' using errcode = '42501';
  end if;
  if old.status <> 'pending' or new.status = 'pending' then
    raise exception 'Only a pending ID document can be decided' using errcode = '42501';
  end if;
  if new.decided_by is null
    or new.decided_by is distinct from (select actor_id from public.current_api_actor())
    or new.decided_at is null then
    raise exception 'An ID document decision requires the current actor and a timestamp' using errcode = '42501';
  end if;
  if new.status = 'rejected' and new.rejection_reason is null then
    raise exception 'An ID document rejection requires a reason' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke execute on function public.guard_id_document_update() from public;
create trigger id_documents_guard_update before update on public.id_documents
  for each row execute function public.guard_id_document_update();

-- migrate:down
drop function public.id_document_storage_path(uuid);
drop table public.id_documents;
drop function public.guard_id_document_update();
drop type public.id_document_status;

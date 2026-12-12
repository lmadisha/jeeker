-- migrate:up
set local lock_timeout = '5s';

-- Category names are unique ignoring case, so "Gardening" and "gardening" cannot both exist.
create unique index categories_name_lower on public.categories (lower(name));

-- A super admin creates or edits a category (insert when p_id is null). Categories are never deleted:
-- is_active = false hides one from Post a job and Add a category. A call that changes nothing records
-- nothing. The audit entry is written in the same transaction. A category has no owner, so there is
-- no own-record rule. Distinct errors: 42501 not a super admin, P0002 no such category, JK003 name
-- taken, 22023 name length or a null name. Only the null booleans of an update keep the current value.
--
-- Before deploying: the unique lower(name) index fails if two names differ only by case. Check with
--   select lower(name) from categories group by 1 having count(*) > 1
-- and rename one of each pair first.
create function public.save_category(p_id uuid, p_name text, p_needs_review boolean, p_is_active boolean)
returns uuid
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor record;
  v_name text := btrim(p_name);
  old record;
  new_id uuid;
  was jsonb := '{}';
  now_ jsonb := '{}';
begin
  select * into actor from public.current_api_actor();
  if actor.actor_id is null or not coalesce(actor.is_active, false)
     or coalesce(actor.admin_level::text, '') <> 'super_admin' then
    raise exception 'Only a super admin can manage categories' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) not between 2 and 60 then
    raise exception 'A category name has 2 to 60 characters' using errcode = '22023';
  end if;
  begin
    if p_id is null then
      perform 1 from public.users where id = actor.actor_id for share;
      if not found or exists (
        select 1 from public.users where id = actor.actor_id
          and (coalesce(admin_level::text, '') <> 'super_admin' or suspended_at is not null)
      ) then
        raise exception 'Only a super admin can manage categories' using errcode = '42501';
      end if;
      insert into public.categories (name, needs_review, is_active)
      values (v_name, coalesce(p_needs_review, false), coalesce(p_is_active, true))
      returning id into new_id;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (actor.actor_id, 'category.create', 'category', new_id,
              jsonb_build_object('to', (select jsonb_build_object('name', c.name,
                'needs_review', c.needs_review, 'is_active', c.is_active)
                from public.categories c where c.id = new_id)));
      return new_id;
    end if;
    -- Lock the row, then lock and re-read the actor: it may have been demoted or suspended while this call waited.
    select * into old from public.categories where id = p_id for update;
    if not found then
      raise exception 'No such category' using errcode = 'P0002';
    end if;
    perform 1 from public.users where id = actor.actor_id for share;
    if not found or exists (
      select 1 from public.users where id = actor.actor_id
        and (coalesce(admin_level::text, '') <> 'super_admin' or suspended_at is not null)
    ) then
      raise exception 'Only a super admin can manage categories' using errcode = '42501';
    end if;
    p_needs_review := coalesce(p_needs_review, old.needs_review);
    p_is_active := coalesce(p_is_active, old.is_active);
    if v_name is distinct from old.name then
      was := was || jsonb_build_object('name', old.name);
      now_ := now_ || jsonb_build_object('name', v_name);
    end if;
    if p_needs_review is distinct from old.needs_review then
      was := was || jsonb_build_object('needs_review', old.needs_review);
      now_ := now_ || jsonb_build_object('needs_review', p_needs_review);
    end if;
    if p_is_active is distinct from old.is_active then
      was := was || jsonb_build_object('is_active', old.is_active);
      now_ := now_ || jsonb_build_object('is_active', p_is_active);
    end if;
    if now_ = '{}' then
      return p_id;
    end if;
    update public.categories set name = v_name, needs_review = p_needs_review, is_active = p_is_active
    where id = p_id;
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (actor.actor_id, 'category.update', 'category', p_id, jsonb_build_object('from', was, 'to', now_));
    return p_id;
  exception when unique_violation then
    raise exception 'That category name is taken' using errcode = 'JK003';
  end;
end
$$;
revoke execute on function public.save_category(uuid, text, boolean, boolean) from public;
grant execute on function public.save_category(uuid, text, boolean, boolean) to jeeker_app;

-- The same for a requirement of a category (insert when p_id is null, adding it to p_category). A
-- requirement never moves to another category and is never deleted. Distinct errors: 42501 not a super
-- admin, P0002 no such category or requirement, 22023 name length.
create function public.save_category_requirement(p_id uuid, p_category uuid, p_name text, p_is_active boolean)
returns uuid
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor record;
  v_name text := btrim(p_name);
  old record;
  new_id uuid;
  was jsonb := '{}';
  now_ jsonb := '{}';
begin
  select * into actor from public.current_api_actor();
  if actor.actor_id is null or not coalesce(actor.is_active, false)
     or coalesce(actor.admin_level::text, '') <> 'super_admin' then
    raise exception 'Only a super admin can manage categories' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) not between 2 and 80 then
    raise exception 'A requirement name has 2 to 80 characters' using errcode = '22023';
  end if;
  if p_id is null then
    perform 1 from public.categories where id = p_category for update;
    if not found then
      raise exception 'No such category' using errcode = 'P0002';
    end if;
  else
    select * into old from public.category_requirements where id = p_id and category_id = p_category for update;
    if not found then
      raise exception 'No such requirement' using errcode = 'P0002';
    end if;
  end if;
  -- Lock and re-read the actor: it may have been demoted or suspended while this call waited for the lock.
  perform 1 from public.users where id = actor.actor_id for share;
  if not found or exists (
    select 1 from public.users where id = actor.actor_id
      and (coalesce(admin_level::text, '') <> 'super_admin' or suspended_at is not null)
  ) then
    raise exception 'Only a super admin can manage categories' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.category_requirements (category_id, name, is_active)
    values (p_category, v_name, coalesce(p_is_active, true))
    returning id into new_id;
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (actor.actor_id, 'category_requirement.create', 'category_requirement', new_id,
            jsonb_build_object('to', jsonb_build_object('category_id', p_category, 'name', v_name,
              'is_active', coalesce(p_is_active, true))));
    return new_id;
  end if;
  p_is_active := coalesce(p_is_active, old.is_active);
  if v_name is distinct from old.name then
    was := was || jsonb_build_object('name', old.name);
    now_ := now_ || jsonb_build_object('name', v_name);
  end if;
  if p_is_active is distinct from old.is_active then
    was := was || jsonb_build_object('is_active', old.is_active);
    now_ := now_ || jsonb_build_object('is_active', p_is_active);
  end if;
  if now_ = '{}' then
    return p_id;
  end if;
  update public.category_requirements set name = v_name, is_active = p_is_active
  where id = p_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'category_requirement.update', 'category_requirement', p_id,
          jsonb_build_object('from', was, 'to', now_));
  return p_id;
end
$$;
revoke execute on function public.save_category_requirement(uuid, uuid, text, boolean) from public;
grant execute on function public.save_category_requirement(uuid, uuid, text, boolean) to jeeker_app;

-- The staff reads: categories already has a select grant and no row-level security; the requirement
-- read policy lets any active actor read every requirement, active or not.

-- migrate:down
set local lock_timeout = '5s';

drop function public.save_category_requirement(uuid, uuid, text, boolean);
drop function public.save_category(uuid, text, boolean, boolean);
drop index public.categories_name_lower;

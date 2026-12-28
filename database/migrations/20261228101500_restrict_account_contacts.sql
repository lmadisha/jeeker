-- migrate:up
-- Any signed-in person's request could read the phone number and the surname of every account (#214). Both are closed
-- here and come only from the functions below. First name, photo path and the ID mark stay readable: the apps show them
-- to other people, and the API decides to whom.
revoke select (phone, surname) on public.users from jeeker_app;

-- The signed-in person's own fields that nobody else may read. Phone and surname are new. "rows" as in the migration of #286.
drop function public.current_user_private_fields();
create function public.current_user_private_fields()
returns table (date_of_birth date, payout_recipient text, phone text, surname text)
language sql stable security definer rows 1 set search_path = pg_catalog, pg_temp as $$
  select u.date_of_birth, u.payout_recipient, u.phone, u.surname
  from public.current_api_actor() a
  join public.users u on u.id = a.actor_id
$$;

-- The phone number of the other person in a booking, from the payment on. Null after a cancellation or a refund.
create function public.booking_contact_phone(p_booking_id uuid) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select u.phone
  from public.bookings b
  cross join public.current_api_actor() a
  join public.users u on u.id = case a.actor_id when b.client_id then b.worker_id when b.worker_id then b.client_id end
  where b.id = p_booking_id and a.is_active
    and b.funded_at is not null and b.status in ('funded', 'marked_done', 'completed', 'disputed')
    and u.erased_at is null
$$;

-- The staff search and the staff page of one account: by id, by the whole phone number, or by the start of a name.
-- The API masks phone and surname. 20 is USER_SEARCH_LIMIT in packages/shared. Three lookups and not one condition with
-- "or": an id and a number are then found through their index.
create function public.admin_find_users(p_id uuid, p_phone text, p_name text)
returns table (
  id uuid, first_name text, surname text, phone text, is_client boolean, is_worker boolean, id_verified boolean,
  admin_level public.admin_level, suspended_at timestamptz, created_at timestamptz
)
language sql stable security definer rows 20 set search_path = pg_catalog, pg_temp as $$
  select u.id, u.first_name, u.surname, u.phone, u.is_client, u.is_worker, u.id_verified,
    u.admin_level, u.suspended_at, u.created_at
  from public.users u
  where exists (select from public.current_api_actor() a where a.is_active and a.admin_level is not null)
    and u.id = any (array(
      select p_id
      union all select id from public.users where phone = p_phone and p_phone <> ''
      union all (select id from public.users where p_name <> ''
        and (starts_with(lower(first_name), lower(p_name)) or starts_with(lower(surname), lower(p_name)))
        order by first_name nulls last, id limit 20)))
  order by u.first_name nulls last, u.id
  limit 20
$$;

revoke execute on function public.current_user_private_fields(), public.booking_contact_phone(uuid),
  public.admin_find_users(uuid, text, text) from public;
grant execute on function public.current_user_private_fields(), public.booking_contact_phone(uuid),
  public.admin_find_users(uuid, text, text) to jeeker_app;

-- migrate:down
drop function public.admin_find_users(uuid, text, text);
drop function public.booking_contact_phone(uuid);
drop function public.current_user_private_fields();
create function public.current_user_private_fields()
returns table (date_of_birth date, payout_recipient text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select u.date_of_birth, u.payout_recipient
  from public.current_api_actor() a
  join public.users u on u.id = a.actor_id
$$;
revoke execute on function public.current_user_private_fields() from public;
grant execute on function public.current_user_private_fields() to jeeker_app;
grant select (phone, surname) on public.users to jeeker_app;

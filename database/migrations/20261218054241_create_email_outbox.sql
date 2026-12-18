-- migrate:up
set local lock_timeout = '5s';

create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in (
    'hired', 'payment_received', 'booking_cancelled', 'job_marked_done', 'job_completed',
    'payout_released', 'refund_issued', 'dispute_opened', 'dispute_decided', 'report_outcome',
    'account_suspended', 'account_restored', 'account_deleted'
  )),
  params jsonb not null default '{}' check (
    jsonb_typeof(params) = 'object' and pg_column_size(params) < 1024
    and params - array['jobTitle', 'cents', 'currency', 'outcome'] = '{}'::jsonb
  ),
  to_email text check (to_email is null or kind = 'account_deleted'),
  dedupe_key text not null unique,
  attempts integer not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  failed_at timestamptz,
  last_error text check (last_error in ('no_address', 'delivery_failed')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(sent_at, failed_at) <= 1),
  check (to_email is null or (sent_at is null and failed_at is null)),
  check (params = '{}'::jsonb or (sent_at is null and failed_at is null))
);

create index email_outbox_due on public.email_outbox (next_attempt_at, id)
  where sent_at is null and failed_at is null;
create index email_outbox_user on public.email_outbox (user_id);

revoke all on public.email_outbox from public, jeeker_app, jeeker_readonly;
grant select, update (attempts, next_attempt_at, sent_at, failed_at, last_error, to_email)
  on public.email_outbox to jeeker_system;
grant select (email_verified_at, erased_at) on public.users to jeeker_system;
alter table public.email_outbox enable row level security;
create policy email_outbox_system_select on public.email_outbox for select to jeeker_system using (true);
create policy email_outbox_system_update on public.email_outbox for update to jeeker_system using (true);

-- Terminal updates scrub the payload without granting the worker write access to params.
create function public.clear_finished_email_payload() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  new.params := '{}';
  new.to_email := null;
  return new;
end
$$;

revoke execute on function public.clear_finished_email_payload() from public;
create trigger email_outbox_clear_payload before update of sent_at, failed_at on public.email_outbox
  for each row when (new.sent_at is not null or new.failed_at is not null)
  execute function public.clear_finished_email_payload();

-- Only the owner-defined event triggers may call this helper. For erasure the
-- recipient check already ran against OLD, before the address was cleared.
create function public.enqueue_event_email(
  recipient uuid, email_kind text, event_key text, email_params jsonb, deleted_address text default null
) returns void
language sql set search_path = pg_catalog as $$
  insert into public.email_outbox (user_id, kind, dedupe_key, params, to_email)
  select recipient, email_kind, email_kind || ':' || event_key || ':' || recipient, email_params, deleted_address
  where (email_kind = 'account_deleted' and deleted_address is not null)
     or (email_kind <> 'account_deleted' and exists (
       select 1 from public.users u where u.id = recipient
         and u.email_verified_at is not null and u.erased_at is null
     ))
  on conflict (dedupe_key) do nothing
$$;

create function public.email_for_notification() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  booking record;
  email_kind text;
  email_params jsonb;
begin
  select b.id, b.client_id, b.worker_id, b.price_cents, b.fee_cents, b.currency, j.title
    into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id
    where b.id = split_part(new.path, '/', 3)::uuid;

  email_params := jsonb_build_object('jobTitle', booking.title);
  case new.kind
    when 'hire' then
      if new.user_id <> booking.worker_id then return new; end if;
      email_kind := 'hired';
    when 'payment' then
      if new.user_id <> booking.client_id then return new; end if;
      email_kind := 'payment_received';
      email_params := email_params || jsonb_build_object(
        'cents', booking.price_cents + booking.fee_cents, 'currency', booking.currency);
    when 'cancellation' then
      email_kind := 'booking_cancelled';
  end case;
  perform public.enqueue_event_email(new.user_id, email_kind, booking.id::text, email_params);
  return new;
exception when others then
  return new;
end
$$;

create function public.email_for_booking() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  title text;
begin
  select j.title into strict title from public.jobs j where j.id = new.job_id;
  if new.status = 'marked_done' then
    perform public.enqueue_event_email(new.client_id, 'job_marked_done', new.id::text, jsonb_build_object('jobTitle', title));
  else
    perform public.enqueue_event_email(new.worker_id, 'job_completed', new.id::text, jsonb_build_object('jobTitle', title));
  end if;
  return new;
exception when others then
  return new;
end
$$;

create function public.email_for_settlement() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  booking record;
  email_params jsonb;
begin
  select b.client_id, b.worker_id, j.title into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id where b.id = new.booking_id;
  email_params := jsonb_build_object('jobTitle', booking.title, 'cents', new.amount_cents, 'currency', new.currency);
  if tg_table_name = 'payouts' then
    perform public.enqueue_event_email(booking.worker_id, 'payout_released', new.booking_id::text, email_params);
  else
    perform public.enqueue_event_email(booking.client_id, 'refund_issued', new.booking_id::text, email_params);
  end if;
  return new;
exception when others then
  return new;
end
$$;

create function public.email_for_dispute() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  booking record;
  email_params jsonb;
begin
  select b.client_id, b.worker_id, j.title into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id where b.id = new.booking_id;
  email_params := jsonb_build_object('jobTitle', booking.title);
  if tg_op = 'INSERT' then
    perform public.enqueue_event_email(
      case new.raised_by when booking.client_id then booking.worker_id when booking.worker_id then booking.client_id end,
      'dispute_opened', new.id::text, email_params);
  else
    email_params := email_params || jsonb_build_object('outcome', new.decision);
    perform public.enqueue_event_email(booking.client_id, 'dispute_decided', new.id::text, email_params);
    perform public.enqueue_event_email(booking.worker_id, 'dispute_decided', new.id::text, email_params);
  end if;
  return new;
exception when others then
  return new;
end
$$;

create function public.email_for_report() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform public.enqueue_event_email(new.reporter_id, 'report_outcome', new.id::text,
    jsonb_build_object('outcome', case when new.status = 'actioned' then 'actioned' else 'closed' end));
  return new;
exception when others then
  return new;
end
$$;

create function public.email_for_account() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.erased_at is not null then
    -- The BEFORE UPDATE trigger already cleared NEW.email.
    if old.erased_at is null and old.email_verified_at is not null then
      perform public.enqueue_event_email(new.id, 'account_deleted', new.id::text, '{}', old.email);
    end if;
  elsif old.suspended_at is null and new.suspended_at is not null then
    perform public.enqueue_event_email(new.id, 'account_suspended', extract(epoch from new.suspended_at)::text, '{}');
  elsif old.suspended_at is not null and new.suspended_at is null then
    perform public.enqueue_event_email(new.id, 'account_restored', extract(epoch from old.suspended_at)::text, '{}');
  end if;
  return new;
exception when others then
  return new;
end
$$;

revoke execute on function public.enqueue_event_email(uuid, text, text, jsonb, text),
  public.email_for_notification(), public.email_for_booking(), public.email_for_settlement(),
  public.email_for_dispute(), public.email_for_report(), public.email_for_account() from public;

create trigger email_outbox_notification after insert on public.notifications
  for each row when (new.kind in ('hire', 'payment', 'cancellation'))
  execute function public.email_for_notification();
create trigger email_outbox_booking after update of status on public.bookings
  for each row when (new.status is distinct from old.status and new.status in ('marked_done', 'completed'))
  execute function public.email_for_booking();
create trigger email_outbox_payout after update of status on public.payouts
  for each row when (new.status = 'sent' and old.status <> 'sent')
  execute function public.email_for_settlement();
create trigger email_outbox_refund after update of status on public.booking_refunds
  for each row when (new.status = 'sent' and old.status <> 'sent')
  execute function public.email_for_settlement();
create trigger email_outbox_dispute_opened after insert on public.disputes
  for each row execute function public.email_for_dispute();
create trigger email_outbox_dispute_decided after update of decision on public.disputes
  for each row when (old.decision is null and new.decision is not null)
  execute function public.email_for_dispute();
create trigger email_outbox_report after update of status on public.reports
  for each row when (old.status = 'open' and new.status in ('closed', 'actioned', 'dismissed'))
  execute function public.email_for_report();
create trigger email_outbox_account after update on public.users for each row
  when (new.suspended_at is distinct from old.suspended_at or new.erased_at is distinct from old.erased_at)
  execute function public.email_for_account();

-- migrate:down
set local lock_timeout = '5s';

drop trigger email_outbox_account on public.users;
drop trigger email_outbox_report on public.reports;
drop trigger email_outbox_dispute_decided on public.disputes;
drop trigger email_outbox_dispute_opened on public.disputes;
drop trigger email_outbox_refund on public.booking_refunds;
drop trigger email_outbox_payout on public.payouts;
drop trigger email_outbox_booking on public.bookings;
drop trigger email_outbox_notification on public.notifications;
drop function public.email_for_account(), public.email_for_report(), public.email_for_dispute(),
  public.email_for_settlement(), public.email_for_booking(), public.email_for_notification(),
  public.enqueue_event_email(uuid, text, text, jsonb, text);
revoke select (email_verified_at, erased_at) on public.users from jeeker_system;
drop table public.email_outbox;
drop function public.clear_finished_email_payload();

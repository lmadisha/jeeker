-- migrate:up
-- A refund or payout that failed 8 times stayed failed: no screen showed it, and nobody could send it again (#232, #250).
-- Finance staff and super admins now read the failed ones and can set one back to pending. The system role still cannot
-- reopen a row. Nobody sees or sends a payment of their own booking.
create function public.read_failed_payments() returns table (
  kind text, id uuid, booking_id uuid, reference text, provider_event_id text, job_title text,
  amount_cents bigint, currency text, reason text, attempts integer, last_error text, failed_at timestamptz
)
language plpgsql stable security definer rows 20 set search_path = pg_catalog, pg_temp as $$
declare
  actor record;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can read failed payments' using errcode = '42501';
  end if;
  return query
    select q.kind, q.id, q.booking_id, q.reference, q.provider_event_id, j.title, q.amount_cents, q.currency, q.reason,
           q.attempts, q.last_error, q.updated_at
    from (
      select 'refund' as kind, r.booking_id as id, r.booking_id, r.booking_id::text as reference,
             null as provider_event_id, r.amount_cents, r.currency, null as reason, r.attempts, r.last_error, r.updated_at
        from public.booking_refunds r where r.status = 'failed'
      union all
      select 'payout', p.booking_id, p.booking_id, p.booking_id::text,
             null, p.amount_cents, p.currency, null, p.attempts, p.last_error, p.updated_at
        from public.payouts p where p.status = 'failed'
      union all
      select 'unmatched_charge', u.id, u.booking_id, u.reference,
             u.provider_event_id, u.amount_cents, u.currency, u.reason, u.attempts, u.last_error, u.updated_at
        from public.unmatched_charges u where u.status = 'failed'
    ) q
    left join public.bookings b on b.id = q.booking_id
    left join public.jobs j on j.id = b.job_id
    where actor.actor_id is distinct from b.client_id and actor.actor_id is distinct from b.worker_id
    order by q.updated_at, q.kind, q.id;
end
$$;
revoke all on function public.read_failed_payments() from public;
grant execute on function public.read_failed_payments() to jeeker_app;

-- Starts a new round of tries. The amount and the key stay, so that the provider never sends the money twice. The next
-- sweep sends it: the function calls no provider.
create function public.retry_failed_payment(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor record;
  payment record;
begin
  -- The level cannot be taken away between this check and the commit.
  perform 1 from public.users where id = (select actor_id from public.current_api_actor()) for share;
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can send a payment again' using errcode = '42501';
  end if;
  case p_kind
    when 'refund' then
      select r.booking_id, r.amount_cents, r.currency, r.status into payment
        from public.booking_refunds r where r.booking_id = p_id for update;
    when 'payout' then
      select p.booking_id, p.amount_cents, p.currency, p.status into payment
        from public.payouts p where p.booking_id = p_id for update;
    when 'unmatched_charge' then
      select u.booking_id, u.amount_cents, u.currency, u.status into payment
        from public.unmatched_charges u where u.id = p_id for update;
  end case;
  if not found then
    raise exception 'No such payment' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.bookings b
             where b.id = payment.booking_id and actor.actor_id in (b.client_id, b.worker_id)) then
    raise exception 'Staff cannot send a payment of their own booking again' using errcode = '42501';
  end if;
  if payment.status <> 'failed' then
    raise exception 'This payment has not failed' using errcode = 'JK005';
  end if;

  case p_kind
    when 'refund' then
      update public.booking_refunds
        set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
        where booking_id = p_id;
    when 'payout' then
      update public.payouts
        set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
        where booking_id = p_id;
    when 'unmatched_charge' then
      update public.unmatched_charges
        set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
        where id = p_id;
  end case;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, p_kind || '.retry', p_kind, p_id, jsonb_build_object(
    'from', 'failed', 'to', 'pending', 'amountCents', payment.amount_cents, 'currency', payment.currency));
end
$$;
revoke all on function public.retry_failed_payment(text, uuid) from public;
grant execute on function public.retry_failed_payment(text, uuid) to jeeker_app;

-- A new refund or payout must have the currency of its booking (#426). The old rule for refunds said "currency =
-- b.currency", and there both names meant the booking's column. Payouts had no rule.
alter policy booking_refunds_system_insert on public.booking_refunds
  with check (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id and b.status = 'refunded'
        and requested_by in (b.client_id, b.worker_id) and booking_refunds.currency = b.currency
    )
    and amount_cents = (
      select sum(l.amount_cents) from public.ledger_entries l
      where l.booking_id = booking_refunds.booking_id and l.type = 'refund'
    )
  );
alter policy payouts_system_insert on public.payouts
  with check (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id and b.status = 'refunded' and payouts.currency = b.currency
    )
    and amount_cents = (
      select l.amount_cents from public.ledger_entries l
      where l.booking_id = payouts.booking_id and l.type = 'release'
    )
  );

-- migrate:down
alter policy booking_refunds_system_insert on public.booking_refunds
  with check (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id and b.status = 'refunded'
        and requested_by in (b.client_id, b.worker_id) and currency = b.currency
    )
    and amount_cents = (
      select sum(l.amount_cents) from public.ledger_entries l
      where l.booking_id = booking_refunds.booking_id and l.type = 'refund'
    )
  );
alter policy payouts_system_insert on public.payouts
  with check (
    exists (select 1 from public.bookings b where b.id = booking_id and b.status = 'refunded')
    and amount_cents = (
      select l.amount_cents from public.ledger_entries l
      where l.booking_id = payouts.booking_id and l.type = 'release'
    )
  );
drop function public.retry_failed_payment(text, uuid);
drop function public.read_failed_payments();

-- migrate:up
create function public.resolve_dispute(
  p_dispute uuid, p_decision public.dispute_decision, p_worker_cents bigint
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor record;
  booking public.bookings%rowtype;
  dispute public.disputes%rowtype;
  worker_cents bigint;
  refund_cents bigint;
  fee_cents bigint;
  resolution jsonb;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can resolve disputes' using errcode = '42501';
  end if;
  -- Hold the actor's eligibility until commit. The booking lock follows the order used by
  -- dispute creation and payment settlement. Each booking has exactly one dispute.
  perform 1 from public.users
    where id = actor.actor_id and suspended_at is null and admin_level in ('finance', 'super_admin')
    for share;
  if not found then
    raise exception 'Only active finance staff can resolve disputes' using errcode = '42501';
  end if;
  select b.* into booking
    from public.disputes d join public.bookings b on b.id = d.booking_id
    where d.id = p_dispute for update of b;
  if not found then
    raise exception 'No such dispute' using errcode = 'P0002';
  end if;
  if actor.actor_id in (booking.client_id, booking.worker_id) then
    raise exception 'Staff cannot resolve their own disputes' using errcode = '42501';
  end if;
  select * into strict dispute from public.disputes where id = p_dispute for update;
  -- Re-check the actor now that the locks are held.
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can resolve disputes' using errcode = '42501';
  end if;
  if actor.actor_id in (booking.client_id, booking.worker_id) then
    raise exception 'Staff cannot resolve their own disputes' using errcode = '42501';
  end if;

  if dispute.status = 'resolved' and (
    p_decision is distinct from dispute.decision or actor.actor_id is distinct from dispute.decided_by
    or p_worker_cents is distinct from case when dispute.decision = 'split' then dispute.worker_payout_cents end
  ) then
    raise exception 'Dispute already resolved' using errcode = 'JK004';
  end if;
  if p_decision is null or (case when p_decision = 'split' then
    p_worker_cents is null or p_worker_cents < 1 or p_worker_cents >= booking.price_cents
    else p_worker_cents is not null end)
  then
    raise exception 'Invalid worker amount' using errcode = 'JK003';
  end if;

  worker_cents := case p_decision when 'release' then booking.price_cents
    when 'split' then p_worker_cents else 0 end;
  fee_cents := case when p_decision = 'refund' then 0 else booking.fee_cents end;
  refund_cents := booking.price_cents + booking.fee_cents - worker_cents - fee_cents;
  resolution := jsonb_build_object(
    'id', p_dispute, 'decision', p_decision, 'status', 'resolved',
    'bookingStatus', case when p_decision = 'release' then 'completed' else 'refunded' end,
    'clientRefundCents', refund_cents, 'workerPayoutCents', worker_cents, 'platformFeeCents', fee_cents,
    'currency', booking.currency
  );
  if dispute.status = 'resolved' then
    return jsonb_build_object('bookingId', booking.id, 'resolution', resolution, 'replayed', true);
  end if;
  if booking.status <> 'disputed' then
    raise exception 'Booking is not disputed' using errcode = 'JK005';
  end if;

  -- Use the existing ledger settlement guard and queue keys. Only positive outflows are recorded.
  insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
  select booking.id, flow.kind, flow.cents, booking.currency, flow.kind::text || ':' || booking.id
  from (values ('refund'::public.ledger_type, refund_cents), ('release', worker_cents), ('fee', fee_cents))
    as flow(kind, cents)
  where flow.cents > 0;

  update public.bookings set status = (resolution->>'bookingStatus')::public.booking_status where id = booking.id;
  if refund_cents > 0 then
    insert into public.booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
    values (booking.id, refund_cents, booking.currency, 'refund:' || booking.id, actor.actor_id);
  end if;
  if worker_cents > 0 then
    insert into public.payouts (booking_id, amount_cents, currency, idempotency_key)
    values (booking.id, worker_cents, booking.currency, 'payout:' || booking.id);
    perform pg_notify('payouts', booking.id::text);
  end if;

  update public.disputes set status = 'resolved', decision = p_decision,
    client_refund_cents = refund_cents, worker_payout_cents = worker_cents,
    decided_by = actor.actor_id, decided_at = now() where id = dispute.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'dispute.resolve', 'dispute', dispute.id,
    resolution - 'id' - 'status' - 'bookingStatus');
  return jsonb_build_object('bookingId', booking.id, 'resolution', resolution, 'replayed', false);
end
$$;
revoke execute on function public.resolve_dispute(uuid, public.dispute_decision, bigint) from public;
grant execute on function public.resolve_dispute(uuid, public.dispute_decision, bigint) to jeeker_app;

-- A null id reads only the queue. Detail is restricted to the actual booking's application and
-- ledger, and projects first names without exposing contact fields or provider identifiers.
create function public.read_admin_disputes(p_dispute uuid)
returns table (id uuid, title text, created_at timestamptz, detail jsonb)
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('finance', 'super_admin'), false) then
    raise exception 'Only active finance staff can review disputes' using errcode = '42501';
  end if;
  if p_dispute is null then
    return query select d.id, j.title, d.created_at, null::jsonb
      from public.disputes d
      join public.bookings b on b.id = d.booking_id
      join public.jobs j on j.id = b.job_id
      where d.status = 'open' and actor.actor_id not in (b.client_id, b.worker_id)
      order by d.created_at, d.id;
    return;
  end if;
  if exists (
    select 1 from public.disputes d join public.bookings b on b.id = d.booking_id
    where d.id = p_dispute and actor.actor_id in (b.client_id, b.worker_id)
  ) then
    raise exception 'Staff cannot review their own disputes' using errcode = '42501';
  end if;

  return query select d.id, j.title, d.created_at, jsonb_build_object(
    'id', d.id, 'createdAt', d.created_at, 'reason', d.reason, 'evidenceKeys', d.evidence, 'raisedBy', d.raised_by,
    'booking', jsonb_build_object(
      'id', b.id, 'title', j.title, 'priceCents', b.price_cents, 'feeCents', b.fee_cents,
      'currency', b.currency, 'status', b.status, 'startsAt', j.starts_at,
      'fundedAt', b.funded_at, 'markedDoneAt', b.marked_done_at,
      'clientFirstName', c.first_name, 'workerFirstName', w.first_name
    ),
    'proofKeys', coalesce((
      select jsonb_agg(p.object_path order by p.created_at, p.id)
      from public.booking_proof_photos p where p.booking_id = b.id and p.uploaded_by = b.worker_id
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'createdAt', m.created_at,
        'sender', case when m.sender_id = b.client_id then 'client' else 'worker' end) order by m.created_at, m.id)
      from public.messages m where m.application_id = b.application_id and m.sender_id in (b.client_id, b.worker_id)
    ), '[]'::jsonb),
    'ledger', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.type, 'amountCents', l.amount_cents,
        'currency', l.currency, 'createdAt', l.created_at) order by l.created_at, l.id)
      from public.ledger_entries l where l.booking_id = b.id
    ), '[]'::jsonb),
    'resolution', case when d.status = 'resolved' then jsonb_build_object(
      'id', d.id, 'decision', d.decision, 'status', d.status, 'bookingStatus', b.status,
      'clientRefundCents', d.client_refund_cents, 'workerPayoutCents', d.worker_payout_cents,
      'platformFeeCents', case when d.decision = 'refund' then 0 else b.fee_cents end,
      'currency', b.currency
    ) end
  )
  from public.disputes d
  join public.bookings b on b.id = d.booking_id
  join public.jobs j on j.id = b.job_id
  join public.users c on c.id = b.client_id
  join public.users w on w.id = b.worker_id
  where d.id = p_dispute;
end
$$;
revoke execute on function public.read_admin_disputes(uuid) from public;
grant execute on function public.read_admin_disputes(uuid) to jeeker_app;

-- migrate:down
drop function public.read_admin_disputes(uuid);
drop function public.resolve_dispute(uuid, public.dispute_decision, bigint);

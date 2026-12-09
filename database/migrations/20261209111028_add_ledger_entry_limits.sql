-- migrate:up
create index ledger_entries_booking_id_idx on public.ledger_entries (booking_id);

create unique index ledger_entries_booking_type_unique on public.ledger_entries (booking_id, type)
where type in ('hold', 'release', 'fee');

-- migrate:down
drop index public.ledger_entries_booking_type_unique;
drop index public.ledger_entries_booking_id_idx;

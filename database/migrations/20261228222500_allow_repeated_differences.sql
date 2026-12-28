-- migrate:up
-- One booking can have two differences of the same kind on one day, for example a refund and a payout that were not sent (#431).
alter table public.reconciliation_differences drop constraint reconciliation_differences_run_id_kind_reference_key;
create index reconciliation_differences_run_idx on public.reconciliation_differences (run_id);

-- migrate:down
drop index public.reconciliation_differences_run_idx;
-- Refuses while a check holds such a pair: delete that check first.
alter table public.reconciliation_differences
  add constraint reconciliation_differences_run_id_kind_reference_key unique (run_id, kind, reference);

-- migrate:up
grant update (status) on public.jobs to jeeker_system;
-- Funding only fills an open job. Other job transitions stay with the client and moderators.
create policy jobs_system_update on public.jobs for update to jeeker_system
  using (status = 'open') with check (status = 'filled');

-- migrate:down
drop policy jobs_system_update on public.jobs;
revoke update (status) on public.jobs from jeeker_system;

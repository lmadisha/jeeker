-- migrate:up
alter table public.jobs
  add column area text check (char_length(area) between 1 and 80);

comment on column public.jobs.area is
  'Client-entered suburb or neighbourhood visible to workers before hire. The exact address remains private.';

grant update (area) on public.jobs to jeeker_app;

-- migrate:down
revoke update (area) on public.jobs from jeeker_app;

alter table public.jobs drop column area;

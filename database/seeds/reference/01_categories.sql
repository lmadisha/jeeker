-- Local placeholders until the launch catalogue is agreed in issue #59.
insert into public.categories (name, needs_review)
values ('Placeholder: Event setup', false),
       ('Placeholder: Other', true)
on conflict (name) do nothing;

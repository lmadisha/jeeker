insert into public.category_requirements (id, category_id, name)
select '50000000-0000-4000-8000-000000000070', id, 'Event safety certificate'
from public.categories
where name = 'Placeholder: Event setup'
on conflict (id) do nothing;

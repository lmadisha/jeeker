insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker)
values ('50000000-0000-4000-8000-000000000001', '+27 000 000 0001', 'Demo', 'Client', '1990-01-01', true, false),
       ('50000000-0000-4000-8000-000000000002', '+27 000 000 0002', 'Demo', 'Worker', '1990-01-01', false, true)
on conflict (id) do nothing;

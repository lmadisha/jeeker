-- Phones are E.164 without spaces, so the dev sign-in can reach them. The demo client is ID-verified (level 2),
-- so it can post jobs. Re-running the seed brings an older row up to date.
insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, id_verified)
values ('50000000-0000-4000-8000-000000000001', '+270000000001', 'Demo', 'Client', '1990-01-01', true, false, true),
       ('50000000-0000-4000-8000-000000000002', '+270000000002', 'Demo', 'Worker', '1990-01-01', false, true, false)
on conflict (id) do update set phone = excluded.phone, id_verified = excluded.id_verified;

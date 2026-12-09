-- Phones are E.164 without spaces and shaped like South African numbers (nine digits after +27), so they can
-- be typed on S-02 as 0000000001 and 0000000002. The demo client is ID-verified (level 2),
-- so it can post jobs. Re-running the seed brings an older row up to date.
insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, id_verified)
values ('50000000-0000-4000-8000-000000000001', '+27000000001', 'Demo', 'Client', '1990-01-01', true, false, true),
       ('50000000-0000-4000-8000-000000000002', '+27000000002', 'Demo', 'Worker', '1990-01-01', false, true, false)
on conflict (id) do update set phone = excluded.phone, id_verified = excluded.id_verified;

-- migrate:up

-- Sign-in creates the account before S-05 collects basic details.
alter table users
  alter column first_name drop not null,
  alter column surname drop not null,
  alter column date_of_birth drop not null,
  add constraint users_details_all_or_none check (
    (first_name is null and surname is null and date_of_birth is null)
    or (first_name is not null and surname is not null and date_of_birth is not null)
  ) not valid;
alter table users validate constraint users_details_all_or_none;

-- migrate:down

-- Fails while any account still has no details: remove or complete those first.
alter table users
  alter column first_name set not null,
  alter column surname set not null,
  alter column date_of_birth set not null;
alter table users drop constraint users_details_all_or_none;

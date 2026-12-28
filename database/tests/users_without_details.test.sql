begin;
select plan(9);

select lives_ok(
  $$ insert into users (id, phone) values (md5('no-details')::uuid, 'test:no-details') $$,
  'an account may be created with no details'
);
select throws_ok(
  $$ insert into users (id, phone, first_name) values (md5('partial')::uuid, 'test:partial', 'Only') $$,
  '23514', null, 'a first name alone is refused'
);
select throws_ok(
  $$ insert into users (id, phone, date_of_birth) values (md5('partial-dob')::uuid, 'test:partial-dob', '1990-01-01') $$,
  '23514', null, 'a date of birth alone is refused'
);
select lives_ok(
  $$ update users set first_name = 'Full', surname = 'Details', date_of_birth = '1990-01-01'
     where id = md5('no-details')::uuid $$,
  'all three details can be saved together'
);
select throws_ok(
  $$ update users set surname = null where id = md5('no-details')::uuid $$,
  '23514', null, 'clearing one detail alone is refused'
);

-- A signed-in user cannot create accounts. They set their date of birth once, with the first details.
update users set first_name = null, surname = null, date_of_birth = null where id = md5('no-details')::uuid;
set local role jeeker_app;
select set_config('app.user_id', md5('no-details')::uuid::text, true);
select throws_ok(
  $$ insert into users (id, phone) values (md5('by-user')::uuid, 'test:by-user') $$,
  '42501', null, 'a signed-in user cannot insert an account'
);
select isnt_empty(
  $$ update users set first_name = 'Self', surname = 'Set', date_of_birth = '1990-01-01'
     where id = md5('no-details')::uuid returning id $$,
  'the first details can be saved with the date of birth'
);
select throws_ok(
  $$ update users set date_of_birth = '1991-01-01' where id = md5('no-details')::uuid $$,
  '42501', null, 'a saved date of birth cannot change'
);
select throws_ok(
  $$ update users set first_name = null, surname = null, date_of_birth = null where id = md5('no-details')::uuid $$,
  '42501', null, 'saved details cannot be cleared to set the date again'
);

select * from finish();
rollback;

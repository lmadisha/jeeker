begin;
select plan(7);

set local role jeeker_app;
set local app.system = 'on';
set local app.user_id = '';

select lives_ok(
  $$ insert into users (id, phone) values (md5('no-details')::uuid, 'test:no-details') $$,
  'system context may create an account with no details'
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

-- A normal signed-in user (app.system off) cannot create accounts or set their own date of birth.
set local app.system = 'off';
select set_config('app.user_id', md5('no-details')::uuid::text, true);
select throws_ok(
  $$ insert into users (id, phone) values (md5('by-user')::uuid, 'test:by-user') $$,
  '42501', null, 'a signed-in user cannot insert an account'
);
reset role;
update users set first_name = null, surname = null, date_of_birth = null where id = md5('no-details')::uuid;
set local role jeeker_app;
set local app.system = 'off';
select set_config('app.user_id', md5('no-details')::uuid::text, true);
select throws_ok(
  $$ update users set first_name = 'Self', surname = 'Set', date_of_birth = '1990-01-01'
     where id = md5('no-details')::uuid $$,
  '42501', null, 'a user cannot set their own date of birth from null'
);

select * from finish();
rollback;

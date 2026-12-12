begin;
select no_plan();
\ir core_access_fixture.sql

insert into public.users (id, phone, admin_level, suspended_at)
values (md5('inactive-super')::uuid, 'test:inactive-super', 'super_admin', now());
insert into public.users (id, phone) values (md5('no-level')::uuid, 'test:no-level');
insert into public.categories (id, name) values (md5('gardening')::uuid, 'Gardening');
insert into public.category_requirements (id, category_id, name)
values (md5('safety')::uuid, md5('gardening')::uuid, 'Safety certificate');

insert into public.offerings (id, worker_id, category_id, base_location)
values (md5('garden-offering')::uuid, md5('worker')::uuid, md5('gardening')::uuid, 'SRID=4326;POINT(18.42 -33.92)');
insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
values (md5('garden-job')::uuid, md5('client')::uuid, md5('gardening')::uuid, 'Mow', 'Lawn', now() + interval '30 days',
        'SRID=4326;POINT(18.42 -33.92)', '1 Road', 10000, 'open');
create temp table before_rows as
  select (select to_jsonb(j) from public.jobs j where id = md5('garden-job')::uuid) as job,
         (select to_jsonb(o) from public.offerings o where id = md5('garden-offering')::uuid) as offering;
grant select on before_rows to jeeker_app;

set local role jeeker_app;
set local app.system = 'off';

-- Only an active super admin may call either function.
select set_config('app.user_id', md5('moderator')::uuid::text, true);
select throws_ok($$ select public.save_category(null, 'Painting', false, true) $$, '42501', null, 'a moderator cannot create a category');
select throws_ok($$ select public.save_category_requirement(null, md5('gardening')::uuid, 'Ladder training', true) $$,
  '42501', null, 'a moderator cannot create a requirement');
select set_config('app.user_id', md5('finance')::uuid::text, true);
select throws_ok($$ select public.save_category(md5('gardening')::uuid, 'Gardening', false, false) $$, '42501', null, 'finance cannot edit a category');
select set_config('app.user_id', md5('support')::uuid::text, true);
select throws_ok($$ select public.save_category(null, 'Painting', false, true) $$, '42501', null, 'support cannot create a category');
select set_config('app.user_id', md5('client')::uuid::text, true);
select throws_ok($$ select public.save_category(null, 'Painting', false, true) $$, '42501', null, 'a client cannot create a category');
select set_config('app.user_id', md5('worker')::uuid::text, true);
select throws_ok($$ select public.save_category_requirement(md5('safety')::uuid, md5('gardening')::uuid, 'x y', false) $$,
  '42501', null, 'a worker cannot edit a requirement');
select set_config('app.user_id', md5('no-level')::uuid::text, true);
select throws_ok($$ select public.save_category(null, 'Painting', false, true) $$, '42501', null, 'an account with no admin level cannot create a category');
select throws_ok($$ select public.save_category_requirement(null, md5('gardening')::uuid, 'Ladder training', true) $$,
  '42501', null, 'an account with no admin level cannot create a requirement');
select throws_ok($$ select public.save_category(md5('gardening')::uuid, 'Gardening', false, true) $$, '42501', null, 'an account with no admin level cannot edit a category');
select set_config('app.user_id', md5('inactive-super')::uuid::text, true);
select throws_ok($$ select public.save_category(null, 'Painting', false, true) $$, '42501', null, 'a suspended super admin cannot create a category');

select set_config('app.user_id', md5('super_admin')::uuid::text, true);
select is((select count(*) from public.categories where name = 'Painting'), 0::bigint, 'refusals changed nothing');
select is((select count(*) from audit_log where action like 'category%'), 0::bigint, 'refusals left no entry');

-- Categories.
select lives_ok($$ select public.save_category(null, '  Painting  ', true, true) $$, 'a super admin creates a category');
select is((select needs_review from public.categories where name = 'Painting'), true, 'the name is trimmed and the flag kept');
select is(
  (select details from audit_log where action = 'category.create'),
  '{"to": {"name": "Painting", "needs_review": true, "is_active": true}}'::jsonb, 'the create is audited with its fields'
);
select is((select actor_id from audit_log where action = 'category.create'), md5('super_admin')::uuid, 'the entry names the caller');
select throws_ok($$ select public.save_category(null, 'painting', false, true) $$, 'JK003', null, 'a name differing by case is taken');
select throws_ok($$ select public.save_category(md5('gardening')::uuid, 'PAINTING', false, true) $$, 'JK003', null, 'a rename onto a taken name is refused');
select throws_ok($$ select public.save_category(null, 'x', false, true) $$, '22023', null, 'a one-character name is refused');
select throws_ok($$ select public.save_category(null, repeat('x', 61), false, true) $$, '22023', null, 'a 61-character name is refused');
select throws_ok($$ select public.save_category(null, null, false, true) $$, '22023', null, 'a null name is refused');
select throws_ok($$ select public.save_category(null, '   ', false, true) $$, '22023', null, 'a blank name is refused');
select throws_ok($$ select public.save_category(md5('nobody')::uuid, 'Plumbing', false, true) $$, 'P0002', null, 'an unknown category is refused');

select lives_ok($$ select public.save_category(md5('gardening')::uuid, 'Gardening', false, false) $$, 'a super admin deactivates a category');
select is((select is_active from public.categories where id = md5('gardening')::uuid), false, 'the category is inactive, not deleted');
select is(
  (select details from audit_log where action = 'category.update'),
  '{"from": {"is_active": true}, "to": {"is_active": false}}'::jsonb, 'the update records only the changed fields'
);
select lives_ok($$ select public.save_category(md5('gardening')::uuid, 'Gardening', false, false) $$, 'a repeat is accepted');
select is((select count(*) from audit_log where action = 'category.update'), 1::bigint, 'a repeat leaves no second entry');
select lives_ok($$ select public.save_category(md5('gardening')::uuid, 'Gardening', null, false) $$, 'a null flag keeps the current value');
select is((select needs_review from public.categories where id = md5('gardening')::uuid), false, 'the kept flag is unchanged');
select lives_ok($$ select public.save_category(md5('gardening')::uuid, 'GARDENING', false, false) $$, 'a category may change the case of its own name');

select lives_ok($$ select public.save_category(md5('gardening')::uuid, 'GARDENING', true, false) $$, 'needs_review flips on a category in use');
select is((select to_jsonb(j) from public.jobs j where id = md5('garden-job')::uuid), (select job from before_rows),
  'an open job in a deactivated category is unchanged');
select is((select to_jsonb(o) from public.offerings o where id = md5('garden-offering')::uuid), (select offering from before_rows),
  'an offering in a deactivated category is unchanged');

-- Requirements.
select lives_ok($$ select public.save_category_requirement(null, md5('gardening')::uuid, ' Ladder training ', true) $$, 'a super admin adds a requirement');
select is(
  (select details->'to'->>'name' from audit_log where action = 'category_requirement.create'),
  'Ladder training', 'the requirement create is audited with the trimmed name'
);
select lives_ok($$ select public.save_category_requirement(md5('safety')::uuid, md5('gardening')::uuid, 'Safety certificate', false) $$,
  'a super admin deactivates a requirement');
select is((select is_active from public.category_requirements where id = md5('safety')::uuid), false, 'the requirement is inactive, not deleted');
select is(
  (select details from audit_log where action = 'category_requirement.update'),
  '{"from": {"is_active": true}, "to": {"is_active": false}}'::jsonb, 'the requirement update records the changed field'
);
select throws_ok($$ select public.save_category_requirement(null, md5('nobody')::uuid, 'Ladder training', true) $$, 'P0002', null, 'an unknown category is refused');
select throws_ok($$ select public.save_category_requirement(md5('safety')::uuid, md5('painting')::uuid, 'Safety', true) $$, 'P0002', null,
  'a requirement is not found under another category');
select throws_ok($$ select public.save_category_requirement(null, md5('gardening')::uuid, 'x', true) $$, '22023', null, 'a one-character requirement is refused');
select throws_ok($$ select public.save_category_requirement(null, md5('gardening')::uuid, repeat('x', 81), true) $$, '22023', null, 'an 81-character requirement is refused');

select is((select count(*) from audit_log where action like 'category%'), 6::bigint, 'each real change left one entry');
select throws_ok(
  $$ insert into audit_log (actor_id, action, target_type, target_id)
     values (md5('super_admin')::uuid, 'category.create', 'category', md5('gardening')::uuid) $$,
  '42501', null, 'a super admin cannot write a category entry directly');
select throws_ok($$ insert into public.categories (name) values ('Direct') $$, '42501', null, 'the app role cannot write categories directly');
select throws_ok($$ update public.category_requirements set is_active = false $$, '42501', null, 'the app role cannot write requirements directly');

reset role;
select is(has_function_privilege('public', 'public.save_category(uuid, text, boolean, boolean)', 'execute'), false, 'public cannot run save_category');
select is(has_function_privilege('public', 'public.save_category_requirement(uuid, uuid, text, boolean)', 'execute'), false,
  'public cannot run save_category_requirement');
select is(has_function_privilege('jeeker_app', 'public.save_category(uuid, text, boolean, boolean)', 'execute'), true, 'the app role can run save_category');
select is(has_function_privilege('jeeker_app', 'public.save_category_requirement(uuid, uuid, text, boolean)', 'execute'), true,
  'the app role can run save_category_requirement');

select * from finish();
rollback;

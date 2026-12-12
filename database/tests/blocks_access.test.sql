begin;
select plan(20);
\ir core_access_fixture.sql

set local role jeeker_app;
select set_config('app.system', 'off', true);
select set_config('app.user_id', md5('client')::uuid::text, true);
select set_config('app.block_peer_id', md5('worker')::uuid::text, true);
select is(public.is_blocked_between(), false, 'no row means no block');
select lives_ok($$insert into public.blocks (blocker_id, blocked_id)
  values (md5('client')::uuid, md5('worker')::uuid)$$, 'actor can insert their own block');
select is((select count(*) from public.blocks), 1::bigint, 'actor can select their own block');
select is(public.is_blocked_between(), true, 'helper sees an outgoing block');
select throws_ok($$insert into public.blocks (blocker_id, blocked_id)
  values (md5('worker')::uuid, md5('client')::uuid)$$, '42501', null, 'actor cannot insert for another user');
select throws_ok($$insert into public.blocks (blocker_id, blocked_id)
  values (md5('client')::uuid, md5('client')::uuid)$$, '23514', null, 'actor cannot block themselves');
select throws_ok($$insert into public.blocks (blocker_id, blocked_id)
  values (md5('client')::uuid, md5('worker')::uuid)$$, '23505', null, 'pair is unique in one direction');
select throws_ok($$update public.blocks set blocked_id = md5('stranger')::uuid$$,
  '42501', null, 'actor cannot update a block');

select set_config('app.user_id', md5('worker')::uuid::text, true);
select set_config('app.block_peer_id', md5('client')::uuid::text, true);
select is((select count(*) from public.blocks), 0::bigint, 'target cannot select an incoming block');
select is(public.is_blocked_between(), true, 'helper sees an incoming block');
with deleted as (delete from public.blocks returning 1)
select is((select count(*) from deleted),
  0::bigint, 'target cannot delete an incoming block');

select set_config('app.user_id', md5('stranger')::uuid::text, true);
select is(public.is_blocked_between(), false, 'an actor with no block against the peer sees no block');
select set_config('app.user_id', md5('suspended')::uuid::text, true);
select throws_ok($$insert into public.blocks (blocker_id, blocked_id)
  values (md5('suspended')::uuid, md5('client')::uuid)$$, '42501', null, 'suspended actor cannot insert');
reset role;
insert into public.blocks (blocker_id, blocked_id) values (md5('suspended')::uuid, md5('client')::uuid);
set local role jeeker_app;
select is((select count(*) from public.blocks), 1::bigint, 'suspended actor can still see their own block');
with deleted as (delete from public.blocks returning 1)
select is((select count(*) from deleted), 0::bigint, 'suspended actor cannot delete a block');
reset role;
delete from public.blocks where blocker_id = md5('suspended')::uuid;
set local role jeeker_system;
select throws_ok('select count(*) from public.blocks', '42501', null, 'jeeker_system cannot read blocks');
set local role jeeker_app;

select set_config('app.user_id', '', true);
select is(public.is_blocked_between(), false, 'helper requires an active actor');
select is((select count(*) from public.blocks), 0::bigint, 'missing actor cannot select');

select set_config('app.user_id', md5('client')::uuid::text, true);
select set_config('app.block_peer_id', md5('worker')::uuid::text, true);
with deleted as (delete from public.blocks returning 1)
select is((select count(*) from deleted),
  1::bigint, 'blocker can delete their block');
select is(public.is_blocked_between(), false, 'helper sees that the block is gone');

select * from finish();
rollback;

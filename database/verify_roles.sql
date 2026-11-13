-- Run through the API's unprivileged database role, with a local test identity.
begin;
select id as client_id from jeeker.accounts where display_name='member5' \gset
select id as worker_id from jeeker.accounts where display_name='member1' \gset
select gen_random_uuid() as admin_id \gset
insert into auth.users values (:'admin_id');
insert into jeeker.accounts values (:'admin_id','Admin');
insert into jeeker.admins values (:'admin_id');

set local role authenticated;
set local request.jwt.claim.sub = :'client_id';
select jeeker_support.open_query('How do I post?') as client_query \gset
set local request.jwt.claim.sub = :'worker_id';
select jeeker_support.open_query('How do I apply?') as worker_query \gset
do $$
begin
  if (select count(*) from jeeker_support.queries) <> 1
     or exists(select from jeeker_support.booking_payments) or exists(select from jeeker_support.members)
     or exists(select from jeeker_support.jobs) or exists(select from jeeker_support.applicants)
     or exists(select from jeeker_support.refunds) then raise exception 'Worker exceeded scope'; end if;
  begin
    perform jeeker_support.resolve((select id from jeeker_support.queries),'test');
    raise exception 'Member resolved a query';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into jeeker.admins values(auth.uid());
    raise exception 'Member self-promoted';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('test.other_query', :'client_query',true);
do $$
begin
  begin
    perform jeeker_support.reply(current_setting('test.other_query')::uuid,'unauthorised');
    raise exception 'Member replied on another query';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claim.sub = :'admin_id';
do $$
begin
  if not jeeker_support.is_admin() or (select count(*) from jeeker_support.queries) <> 3
     or not exists(select from jeeker_support.booking_payments) or not exists(select from jeeker_support.jobs)
     or not exists(select from jeeker_support.refunds) or not exists(select from jeeker_support.applicants)
     or (select count(*) from jeeker_support.members) <> 6 then raise exception 'Missing admin data'; end if;
  begin
    update jeeker_support.refunds set state='failed';
    raise exception 'Admin updated refunds through read view';
  exception when insufficient_privilege then null;
  end;
end $$;
select jeeker_support.reply(:'client_query','Here is how to post.');
select jeeker_support.resolve(:'client_query','Posting instructions provided.');
set local request.jwt.claim.sub = :'client_id';
do $$
begin
  if exists(select from jeeker_support.members) or exists(select from jeeker_support.queries where reason='How do I apply?')
     or not exists(select from jeeker_support.replies where from_admin)
     or not exists(select from jeeker_support.queries where resolution='Posting instructions provided.')
     then raise exception 'Incorrect client visibility'; end if;
end $$;
set local request.jwt.claim.sub = :'worker_id';
do $$
begin
  if exists(select from jeeker_support.replies) then raise exception 'Cross-member reply leak'; end if;
end $$;
reset role;
do $$
begin
  if not exists(select from jeeker.issue_reports q join jeeker.admins a on q.resolved_by=a.account_id
    where q.resolved_at is not null and q.resolution='Posting instructions provided.') then
    raise exception 'Missing admin resolution attribution';
  end if;
end $$;
delete from jeeker.admins where account_id=:'admin_id';
set local role authenticated;
set local request.jwt.claim.sub = :'admin_id';
do $$
begin
  if jeeker_support.is_admin() or exists(select from jeeker_support.queries) or exists(select from jeeker_support.members)
    then raise exception 'Revoked admin retained access'; end if;
end $$;
rollback;

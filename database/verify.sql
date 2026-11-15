-- Disposable fixtures used only by verify.sh.
set search_path = jeeker, pg_catalog;
insert into auth.users select gen_random_uuid() from generate_series(1,5);
insert into accounts select id, 'member' || row_number() over (order by id) from auth.users;
insert into clients select id from accounts where display_name='member5';
insert into workers(account_id, introduction, city, skills)
  select id, 'Event support', 'Mthatha', array['events'] from accounts where display_name <> 'member5';
insert into categories(name) values ('Events'),('Cleaning');
insert into worker_categories select account_id, id from workers cross join categories;
insert into payout_accounts select account_id,'test',account_id::text,true from workers;
insert into postings(client_id,category_id,title,description,city,area,cadence,worker_pay_minor,max_workers,policy_version)
  select account_id,1,'Event support','Set up and clear','Mthatha','Central','once',100000,2,'za-draft' from clients;
insert into occurrences(posting_id,starts_at,ends_at) select id, now()+interval '1 day',now()+interval '2 days' from postings;
insert into applications(occurrence_id,worker_id,statement)
  select o.id,w.account_id,replace(a.display_name,'member','worker') from workers w
  join accounts a on a.id=w.account_id cross join occurrences o;
do $$
declare
  booked bookings%rowtype;
  issue uuid;
  temp_booking uuid;
begin
  if (select count(*) from worker_categories)<>8 then raise exception 'Missing categories'; end if;
  insert into bookings(application_id,occurrence_id) select id,occurrence_id from applications where statement='worker1' returning * into booked;
  if booked.client_fee_minor<>15000 or booked.client_total_minor<>115000 then raise exception 'Fee mismatch'; end if;
  begin
    insert into payments(booking_id,provider,beneficiary_ref,earned_minor) values (booked.id,'test','ref',100000);
    raise exception 'Unexpected early checkout' using errcode='XX000';
  exception when raise_exception then
    if sqlerrm <> 'Payment requires confirmed completed work' then raise; end if;
  end;
  insert into bookings(application_id,occurrence_id) select id,occurrence_id from applications where statement='worker4' returning id into temp_booking;
  update bookings set state='cancelled' where id=temp_booking;
  if (select occupied from occurrences) <> 1 then raise exception 'Place did not reopen'; end if;
  update bookings set state='awaiting_confirmation' where id=booked.id;
  update bookings set state='completed' where id=booked.id;
  insert into payments(booking_id,provider,beneficiary_ref,earned_minor,collected_at) values (booked.id,'test','ref',100000,now());
  insert into issue_reports(reporter_id,booking_id,kind,reason) select account_id,booked.id,'refund','Partial return' from clients returning id into issue;
  insert into refunds(booking_id,issue_id,work_minor,fee_minor) values (booked.id,issue,20000,3000);
  begin
    insert into refunds(booking_id,issue_id,work_minor,fee_minor) values (booked.id,issue,80001,12000);
    raise exception 'Excess refund accepted';
  exception when check_violation then null;
  end;
  update refunds set state='failed' where booking_id=booked.id;
  insert into refunds(booking_id,issue_id,work_minor,fee_minor) values (booked.id,issue,100000,15000);
end $$;

begin;
select plan(3);

select has_role('jeeker_migrator', 'migrator role exists');
select has_role('jeeker_app', 'app role exists');
select has_role('jeeker_readonly', 'readonly role exists');

select * from finish();
rollback;

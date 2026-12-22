\set ON_ERROR_STOP on
begin;

insert into auth.users (id,email) values
 ('10000000-0000-4000-8000-000000000001','owner@example.test'),
 ('10000000-0000-4000-8000-000000000002','viewer@example.test'),
 ('10000000-0000-4000-8000-000000000003','editor@example.test'),
 ('10000000-0000-4000-8000-000000000004','extra1@example.test'),
 ('10000000-0000-4000-8000-000000000005','extra2@example.test'),
 ('10000000-0000-4000-8000-000000000006','extra3@example.test'),
 ('10000000-0000-4000-8000-000000000007','extra4@example.test');

insert into public.projects (id,user_id,title) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Integration test project');

insert into public.project_members (project_id,invited_email,user_id,role,status,invited_by) values
 ('20000000-0000-4000-8000-000000000001','viewer@example.test','10000000-0000-4000-8000-000000000002','viewer','active','10000000-0000-4000-8000-000000000001'),
 ('20000000-0000-4000-8000-000000000001','editor@example.test','10000000-0000-4000-8000-000000000003','editor','active','10000000-0000-4000-8000-000000000001'),
 ('20000000-0000-4000-8000-000000000001','extra1@example.test','10000000-0000-4000-8000-000000000004','viewer','invited','10000000-0000-4000-8000-000000000001'),
 ('20000000-0000-4000-8000-000000000001','extra2@example.test','10000000-0000-4000-8000-000000000005','viewer','disabled','10000000-0000-4000-8000-000000000001');

do $$
begin
  begin
    insert into public.project_members (project_id,invited_email,role,invited_by)
    values ('20000000-0000-4000-8000-000000000001','extra3@example.test','viewer','10000000-0000-4000-8000-000000000001');
    raise exception 'Fifth member insert unexpectedly succeeded';
  exception when others then
    if sqlerrm = 'Fifth member insert unexpectedly succeeded' then raise; end if;
    if position('no more than five people' in sqlerrm) = 0 then raise; end if;
  end;
end;
$$;

do $$
begin
  if public.project_access_role('20000000-0000-4000-8000-000000000001') is not null then
    raise exception 'Unauthenticated role lookup should not grant access';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$
begin
  if public.project_access_role('20000000-0000-4000-8000-000000000001') <> 'viewer' then
    raise exception 'Viewer membership was not resolved';
  end if;
  if public.project_can_edit('20000000-0000-4000-8000-000000000001') then
    raise exception 'Viewer unexpectedly has edit permission';
  end if;
end;
$$;
select count(*) from public.projects where id='20000000-0000-4000-8000-000000000001';
do $$
begin
  begin
    insert into public.gis_drafts(user_id,project_id,name,data)
    values ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','viewer forbidden','{}');
    raise exception 'Viewer unexpectedly inserted a GIS draft';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
do $$
begin
  if public.project_access_role('20000000-0000-4000-8000-000000000001') <> 'editor' then
    raise exception 'Editor membership was not resolved';
  end if;
  if not public.project_can_edit('20000000-0000-4000-8000-000000000001') then
    raise exception 'Editor did not receive edit permission';
  end if;
end;
$$;
insert into public.gis_drafts(user_id,project_id,name,data)
values ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','editor allowed','{}');

rollback;

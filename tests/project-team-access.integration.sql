\set ON_ERROR_STOP on
begin;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_event_trigger
    WHERE evtname = 'ensure_rls'
      AND evtevent = 'ddl_command_end'
      AND evtenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'The RLS-on-create event trigger is missing or disabled.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'rls_auto_enable'
      AND p.prosecdef
  ) THEN
    RAISE EXCEPTION 'The RLS-on-create event-trigger function is missing or not SECURITY DEFINER.';
  END IF;
  IF has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.rls_auto_enable()', 'EXECUTE') THEN
    RAISE EXCEPTION 'RLS event-trigger function execution privileges do not match the secure Production configuration.';
  END IF;
  IF NOT has_function_privilege('anon', 'public.sync_rayanaqua_project_legacy_fields()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.sync_rayanaqua_project_legacy_fields()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Project alias trigger function grants are missing for the application roles.';
  END IF;
END;
$$;

CREATE TABLE public.__rls_auto_enable_integration_test (id integer);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = '__rls_auto_enable_integration_test'
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'New public tables are not automatically protected by RLS.';
  END IF;
END;
$$;
DROP TABLE public.__rls_auto_enable_integration_test;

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

insert into public.calculations (user_id,project_id,data)
values ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','{"kind":"owner-seed"}');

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
  if private.project_access_role('20000000-0000-4000-8000-000000000001') is not null then
    raise exception 'Unauthenticated role lookup should not grant access';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$
begin
  if private.project_access_role('20000000-0000-4000-8000-000000000001') <> 'viewer' then
    raise exception 'Viewer membership was not resolved';
  end if;
  if private.project_can_edit('20000000-0000-4000-8000-000000000001') then
    raise exception 'Viewer unexpectedly has edit permission';
  end if;
end;
$$;
do $test$
declare project_rows integer; calculation_rows integer;
begin
  select count(*) into project_rows from public.projects
  where id='20000000-0000-4000-8000-000000000001';
  select count(*) into calculation_rows from public.calculations
  where project_id='20000000-0000-4000-8000-000000000001';
  if project_rows <> 1 then raise exception 'Active viewer must read the shared project'; end if;
  if calculation_rows <> 1 then raise exception 'Active viewer must read shared project calculations'; end if;
end;
$test$;
do $test$
begin
  begin
    insert into public.calculations (user_id,project_id,data)
    values ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','{"kind":"viewer-forbidden"}');
    raise exception 'Viewer unexpectedly inserted a project calculation';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;
do $test$
begin
  begin
    insert into public.gis_drafts(user_id,project_id,name,data)
    values ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','viewer forbidden','{}');
    raise exception 'Viewer unexpectedly inserted a GIS draft';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;


reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',true);
do $$
begin
  if private.project_access_role('20000000-0000-4000-8000-000000000001') is not null then
    raise exception 'Pending invitation must not grant project access before activation';
  end if;
end;
$$;
do $$
declare member_rows integer; project_rows integer;
begin
  select count(*) into member_rows from public.project_members
  where project_id='20000000-0000-4000-8000-000000000001'
    and user_id='10000000-0000-4000-8000-000000000004';
  select count(*) into project_rows from public.projects
  where id='20000000-0000-4000-8000-000000000001';
  if member_rows <> 1 then raise exception 'Pending invitee must see only their own invitation row'; end if;
  if project_rows <> 0 then raise exception 'Pending invitee must not read project data before activation'; end if;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000008',true);
do $$
begin
  if private.project_owner_user_id('20000000-0000-4000-8000-000000000001') is not null then
    raise exception 'An unrelated authenticated user must not receive the project owner identity';
  end if;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
do $$
begin
  if private.project_access_role('20000000-0000-4000-8000-000000000001') <> 'editor' then
    raise exception 'Editor membership was not resolved';
  end if;
  if not private.project_can_edit('20000000-0000-4000-8000-000000000001') then
    raise exception 'Editor did not receive edit permission';
  end if;
end;
$$;
insert into public.gis_drafts(user_id,project_id,name,data)
values ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','editor allowed','{}');
insert into public.calculations (user_id,project_id,data)
values ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','{"kind":"editor-allowed"}');

do $test$
begin
  if not exists (select 1 from pg_trigger where tgname='enforce_gis_draft_chunk_quota' and not tgisinternal) then
    raise exception 'The existing GIS quota trigger must be preserved';
  end if;
  if not exists (select 1 from pg_trigger where tgname='sync_rayanaqua_project_legacy_fields' and not tgisinternal) then
    raise exception 'The existing legacy-field synchronization trigger must be preserved';
  end if;
  if not exists (select 1 from pg_trigger where tgname='project_member_limit_before_insert' and not tgisinternal) then
    raise exception 'The five-person project member limit trigger must exist';
  end if;
end;
$test$;

do $$
begin
  if has_function_privilege('anon', 'private.project_access_role(uuid)', 'EXECUTE') then
    raise exception 'Anonymous users must not execute project access helpers';
  end if;
  if has_function_privilege('anon', 'private.project_owner_user_id(uuid)', 'EXECUTE') then
    raise exception 'Anonymous users must not query project owner identities';
  end if;
  if has_function_privilege('anon', 'public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text)', 'EXECUTE') then
    raise exception 'Anonymous users must not upload GIS draft chunks';
  end if;
  if has_function_privilege('anon', 'public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text)', 'EXECUTE') then
    raise exception 'Anonymous users must not complete GIS draft revisions';
  end if;
  if has_function_privilege('authenticated', 'public.enforce_project_member_limit()', 'EXECUTE') then
    raise exception 'Trigger-only member limit function must not be directly executable';
  end if;
  if not has_function_privilege('authenticated', 'public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text)', 'EXECUTE') then
    raise exception 'Authenticated project editors must retain GIS chunk upload access';
  end if;
  if (select prosecdef from pg_proc where oid='public.store_gis_draft_chunk(uuid,uuid,integer,integer,bigint,text)'::regprocedure) then
    raise exception 'GIS chunk upload RPC must execute under caller RLS';
  end if;
  if (select prosecdef from pg_proc where oid='public.complete_gis_draft_revision(uuid,uuid,integer,bigint,text)'::regprocedure) then
    raise exception 'GIS chunk completion RPC must execute under caller RLS';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$
begin
  if private.project_owner_user_id('20000000-0000-4000-8000-000000000001') is not null then
    raise exception 'Viewer must not receive the project owner identity';
  end if;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
do $$
begin
  if private.project_owner_user_id('20000000-0000-4000-8000-000000000001') <> '10000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'Project editor must be able to validate the owner identity for permitted project updates';
  end if;
end;
$$;

rollback;

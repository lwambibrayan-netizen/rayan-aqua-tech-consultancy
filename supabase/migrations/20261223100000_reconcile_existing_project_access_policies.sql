-- Reconcile existing project databases with the tested member-access policy set.
-- This migration is additive: it preserves existing project rows, GIS quota
-- enforcement, legacy-field synchronization, and any unrelated triggers.
-- Apply after the invitation-activation and private-helper migrations.

create or replace function public.enforce_project_member_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.project_id::text, 0));
  select count(*) into v_count
  from public.project_members
  where project_id = new.project_id;
  if v_count >= 4 then
    raise exception 'A project can have no more than five people including its owner.';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_project_member_limit() from public, anon, authenticated, service_role;
drop trigger if exists project_member_limit_before_insert on public.project_members;
create trigger project_member_limit_before_insert
before insert on public.project_members
for each row execute function public.enforce_project_member_limit();

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_documents enable row level security;
alter table public.gis_drafts enable row level security;
alter table public.gis_draft_chunks enable row level security;

-- Project access: active members can read; editors can change; only owners
-- can create or delete projects.
drop policy if exists "engineers manage own projects" on public.projects;
drop policy if exists "project members can read projects" on public.projects;
drop policy if exists "owners create projects" on public.projects;
drop policy if exists "editors update projects" on public.projects;
drop policy if exists "owners delete projects" on public.projects;

create policy "project members can read projects" on public.projects
for select to authenticated
using (private.project_access_role(id) is not null);

create policy "owners create projects" on public.projects
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy "editors update projects" on public.projects
for update to authenticated
using (private.project_can_edit(id))
with check (private.project_can_edit(id) and user_id = private.project_owner_user_id(id));

create policy "owners delete projects" on public.projects
for delete to authenticated
using (private.project_is_owner(id));

-- Shared project documents.
drop policy if exists "engineers manage own project documents" on public.project_documents;
drop policy if exists "project members read documents" on public.project_documents;
drop policy if exists "editors write documents" on public.project_documents;
drop policy if exists "editors update documents" on public.project_documents;
drop policy if exists "editors delete documents" on public.project_documents;

create policy "project members read documents" on public.project_documents
for select to authenticated
using (private.project_access_role(project_id) is not null);

create policy "editors write documents" on public.project_documents
for insert to authenticated
with check (private.project_can_edit(project_id) and user_id = (select auth.uid()));

create policy "editors update documents" on public.project_documents
for update to authenticated
using (private.project_can_edit(project_id))
with check (private.project_can_edit(project_id));

create policy "editors delete documents" on public.project_documents
for delete to authenticated
using (private.project_can_edit(project_id));

-- Shared GIS drafts.
drop policy if exists "engineers manage own GIS drafts" on public.gis_drafts;
drop policy if exists "project members read GIS drafts" on public.gis_drafts;
drop policy if exists "editors insert GIS drafts" on public.gis_drafts;
drop policy if exists "editors update GIS drafts" on public.gis_drafts;
drop policy if exists "editors delete GIS drafts" on public.gis_drafts;

create policy "project members read GIS drafts" on public.gis_drafts
for select to authenticated
using (private.project_access_role(project_id) is not null);

create policy "editors insert GIS drafts" on public.gis_drafts
for insert to authenticated
with check (private.project_can_edit(project_id) and user_id = (select auth.uid()));

create policy "editors update GIS drafts" on public.gis_drafts
for update to authenticated
using (private.project_can_edit(project_id))
with check (private.project_can_edit(project_id));

create policy "editors delete GIS drafts" on public.gis_drafts
for delete to authenticated
using (private.project_can_edit(project_id));

-- Shared chunked GIS storage. Existing quota triggers are deliberately kept.
drop policy if exists "engineers manage own GIS draft chunks" on public.gis_draft_chunks;
drop policy if exists "project members read GIS chunks" on public.gis_draft_chunks;
drop policy if exists "editors insert GIS chunks" on public.gis_draft_chunks;
drop policy if exists "editors update GIS chunks" on public.gis_draft_chunks;
drop policy if exists "editors delete GIS chunks" on public.gis_draft_chunks;

create policy "project members read GIS chunks" on public.gis_draft_chunks
for select to authenticated
using (private.project_access_role(project_id) is not null);

create policy "editors insert GIS chunks" on public.gis_draft_chunks
for insert to authenticated
with check (private.project_can_edit(project_id) and user_id = (select auth.uid()));

create policy "editors update GIS chunks" on public.gis_draft_chunks
for update to authenticated
using (private.project_can_edit(project_id))
with check (private.project_can_edit(project_id));

create policy "editors delete GIS chunks" on public.gis_draft_chunks
for delete to authenticated
using (private.project_can_edit(project_id));

-- Project members may see their own pending invitation row, but cannot read
-- project data until the invitation has been activated by their own sign-in.
drop policy if exists "project members visible to owner or member" on public.project_members;
drop policy if exists "project owners manage members" on public.project_members;
drop policy if exists "project team rows visible to owners active members and invitee" on public.project_members;
drop policy if exists "project owners insert members" on public.project_members;
drop policy if exists "project owners update members" on public.project_members;
drop policy if exists "project owners delete members" on public.project_members;

create policy "project team rows visible to owners active members and invitee"
on public.project_members
for select to authenticated
using (
  private.project_is_owner(project_id)
  or private.project_access_role(project_id) is not null
  or (user_id = (select auth.uid()) and status = 'invited')
);

create policy "project owners insert members" on public.project_members
for insert to authenticated
with check (private.project_is_owner(project_id));

create policy "project owners update members" on public.project_members
for update to authenticated
using (private.project_is_owner(project_id))
with check (private.project_is_owner(project_id));

create policy "project owners delete members" on public.project_members
for delete to authenticated
using (private.project_is_owner(project_id));

-- Some deployments store calculations in a separate table. Reconcile it only
-- when the expected project and user ownership columns are present.
do $$
begin
  if to_regclass('public.calculations') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'calculations' and column_name = 'project_id'
     )
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'calculations' and column_name = 'user_id'
     ) then
    execute 'alter table public.calculations enable row level security';
    execute 'drop policy if exists "engineers manage own calculations" on public.calculations';
    execute 'drop policy if exists "users manage own calculations" on public.calculations';
    execute 'drop policy if exists "project members read calculations" on public.calculations';
    execute 'drop policy if exists "editors insert calculations" on public.calculations';
    execute 'drop policy if exists "editors update calculations" on public.calculations';
    execute 'drop policy if exists "editors delete calculations" on public.calculations';
    execute 'drop policy if exists "users manage standalone calculations" on public.calculations';
    execute 'create policy "project members read calculations" on public.calculations
      for select to authenticated using (project_id is not null and private.project_access_role(project_id) is not null)';
    execute 'create policy "editors insert calculations" on public.calculations
      for insert to authenticated with check (project_id is not null and private.project_can_edit(project_id) and user_id = (select auth.uid()))';
    execute 'create policy "editors update calculations" on public.calculations
      for update to authenticated using (project_id is not null and private.project_can_edit(project_id))
      with check (project_id is not null and private.project_can_edit(project_id))';
    execute 'create policy "editors delete calculations" on public.calculations
      for delete to authenticated using (project_id is not null and private.project_can_edit(project_id))';
    execute 'create policy "users manage standalone calculations" on public.calculations
      for all to authenticated using (project_id is null and user_id = (select auth.uid()))
      with check (project_id is null and user_id = (select auth.uid()))';
  end if;
end;
$$;

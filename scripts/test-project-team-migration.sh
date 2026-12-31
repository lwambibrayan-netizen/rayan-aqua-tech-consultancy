#!/usr/bin/env bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 <<'SQL'
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema if not exists auth;
create table auth.users (
  id uuid primary key,
  email text unique
);
create or replace function auth.uid()
returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
SQL

psql -v ON_ERROR_STOP=1 -f supabase/schema.sql
# Simulate the production-only calculations table and legacy-field trigger.
# The reconciliation migration must preserve these unrelated production objects.
psql -v ON_ERROR_STOP=1 <<'SQL'
create table public.calculations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.calculations enable row level security;
grant select, insert, update, delete on public.calculations to authenticated;
create or replace function public.sync_rayanaqua_project_legacy_fields()
returns trigger language plpgsql set search_path = ''
as $function$
begin
  return new;
end;
$function$;
create trigger sync_rayanaqua_project_legacy_fields
before insert or update on public.projects
for each row execute function public.sync_rayanaqua_project_legacy_fields();
SQL
psql -v ON_ERROR_STOP=1 -f supabase/migrations/202612210001_project_team_access.sql
# Recreate the legacy Production RLS policy names and owner-only behaviour.
psql -v ON_ERROR_STOP=1 <<'SQL'
drop policy if exists "project members can read projects" on public.projects;
drop policy if exists "owners create projects" on public.projects;
drop policy if exists "editors update projects" on public.projects;
drop policy if exists "owners delete projects" on public.projects;
create policy "engineers manage own projects" on public.projects
for all to authenticated using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));
create policy "editors update projects" on public.projects
for update to authenticated using (public.project_can_edit(id))
with check (public.project_can_edit(id) and user_id = public.project_owner_user_id(id));

drop policy if exists "project members read documents" on public.project_documents;
drop policy if exists "editors write documents" on public.project_documents;
drop policy if exists "editors update documents" on public.project_documents;
drop policy if exists "editors delete documents" on public.project_documents;
create policy "engineers manage own project documents" on public.project_documents
for all to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
);

drop policy if exists "project members read GIS drafts" on public.gis_drafts;
drop policy if exists "editors insert GIS drafts" on public.gis_drafts;
drop policy if exists "editors update GIS drafts" on public.gis_drafts;
drop policy if exists "editors delete GIS drafts" on public.gis_drafts;
create policy "engineers manage own GIS drafts" on public.gis_drafts
for all to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
);

drop policy if exists "project members read GIS chunks" on public.gis_draft_chunks;
drop policy if exists "editors insert GIS chunks" on public.gis_draft_chunks;
drop policy if exists "editors update GIS chunks" on public.gis_draft_chunks;
drop policy if exists "editors delete GIS chunks" on public.gis_draft_chunks;
create policy "engineers manage own GIS draft chunks" on public.gis_draft_chunks
for all to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.gis_drafts d
    where d.id = gis_draft_chunks.draft_id and d.user_id = (select auth.uid())
      and d.project_id = gis_draft_chunks.project_id
  )
) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.gis_drafts d
    where d.id = draft_id and d.user_id = (select auth.uid()) and d.project_id = project_id
  )
);

drop policy if exists "project team rows visible to owners active members and invitee" on public.project_members;
drop policy if exists "project owners insert members" on public.project_members;
drop policy if exists "project owners update members" on public.project_members;
drop policy if exists "project owners delete members" on public.project_members;
drop policy if exists "project members read calculations" on public.calculations;
drop policy if exists "editors insert calculations" on public.calculations;
drop policy if exists "editors update calculations" on public.calculations;
drop policy if exists "editors delete calculations" on public.calculations;
drop policy if exists "users manage standalone calculations" on public.calculations;
create policy "engineers manage own calculations" on public.calculations
for all to authenticated using (
  user_id = (select auth.uid()) and (
    project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
    )
  )
) with check (
  user_id = (select auth.uid()) and (
    project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
    )
  )
);
SQL
# Emulate the older Production schema, which predates the five-person trigger.
psql -v ON_ERROR_STOP=1 <<'SQL'
drop trigger if exists project_member_limit_before_insert on public.project_members;
drop function if exists public.enforce_project_member_limit();
SQL
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223003748_harden_project_team_rpc_privileges.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090023_require_invitation_activation.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090101_move_project_rls_helpers_private.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090249_fix_chunk_rpc_private_helper.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090907_run_gis_chunk_rpcs_as_invoker.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223180653_reconcile_existing_project_access_policies.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261230120000_desktop_device_activation.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261230133000_public_desktop_registration.sql
psql -v ON_ERROR_STOP=1 <<'SQL'
do $do$
declare
  i integer;
  allowed boolean;
begin
  for i in 1..5 loop
    select public.reserve_desktop_registration(repeat('a', 64), repeat(chr(96 + i), 64)) into allowed;
    if not allowed then raise exception 'IP registration limit rejected attempt % unexpectedly', i; end if;
  end loop;
  select public.reserve_desktop_registration(repeat('a', 64), repeat('b', 64)) into allowed;
  if allowed then raise exception 'IP registration limit allowed a sixth attempt'; end if;

  for i in 1..3 loop
    select public.reserve_desktop_registration(repeat('c', 64), repeat('f', 64)) into allowed;
    if not allowed then raise exception 'Email registration limit rejected attempt % unexpectedly', i; end if;
  end loop;
  select public.reserve_desktop_registration(repeat('e', 64), repeat('f', 64)) into allowed;
  if allowed then raise exception 'Email registration limit allowed a fourth attempt'; end if;

  if has_table_privilege('anon', 'public.desktop_registration_attempts', 'select')
     or has_table_privilege('authenticated', 'public.desktop_registration_attempts', 'select') then
    raise exception 'Registration attempt hashes are exposed to client roles';
  end if;
  if not has_function_privilege('service_role', 'public.reserve_desktop_registration(text,text)', 'execute') then
    raise exception 'Service role cannot reserve a registration attempt';
  end if;
end
$do$;
SQL
psql -v ON_ERROR_STOP=1 -f tests/project-team-access.integration.sql

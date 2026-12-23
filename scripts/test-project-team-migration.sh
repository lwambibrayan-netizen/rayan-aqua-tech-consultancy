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
psql -v ON_ERROR_STOP=1 -f tests/project-team-access.integration.sql

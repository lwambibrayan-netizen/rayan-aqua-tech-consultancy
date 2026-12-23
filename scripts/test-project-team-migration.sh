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
psql -v ON_ERROR_STOP=1 -f supabase/migrations/202612210001_project_team_access.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223003748_harden_project_team_rpc_privileges.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090023_require_invitation_activation.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090101_move_project_rls_helpers_private.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090249_fix_chunk_rpc_private_helper.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261223090907_run_gis_chunk_rpcs_as_invoker.sql
psql -v ON_ERROR_STOP=1 -f tests/project-team-access.integration.sql

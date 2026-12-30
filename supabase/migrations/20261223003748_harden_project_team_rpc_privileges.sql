-- Restrict project-team and GIS RPC functions to the authenticated project workflow.
-- RLS helper functions remain callable by authenticated users because policies invoke them;
-- every helper verifies the current auth.uid() against project membership.
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

create or replace function public.project_owner_user_id(p_project_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, auth
as $$
  select p.user_id
  from public.projects p
  where p.id = p_project_id
    and auth.uid() is not null
    and public.project_access_role(p_project_id) in ('owner', 'editor');
$$;

-- Trigger-only function: it must not be callable through PostgREST RPC.
-- Older Production databases may not have received the member-limit trigger yet.
-- The later reconciliation migration creates it without affecting existing rows.
do $guard$
begin
  if to_regprocedure('public.enforce_project_member_limit()') is not null then
    execute 'revoke all on function public.enforce_project_member_limit() from public, anon, authenticated, service_role';
  end if;
end;
$guard$;

-- RLS helper functions: allow authenticated calls for policies, deny anonymous/public calls.
revoke all on function public.project_access_role(uuid) from public, anon;
revoke all on function public.project_is_owner(uuid) from public, anon;
revoke all on function public.project_owner_user_id(uuid) from public, anon;
revoke all on function public.project_can_edit(uuid) from public, anon;
grant execute on function public.project_access_role(uuid) to authenticated;
grant execute on function public.project_is_owner(uuid) to authenticated;
grant execute on function public.project_owner_user_id(uuid) to authenticated;
grant execute on function public.project_can_edit(uuid) to authenticated;

-- These write RPCs are intentionally available to signed-in project editors only.
-- Their bodies validate auth.uid() and the caller's project edit permission.
revoke all on function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) from public, anon;
revoke all on function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) from public, anon;
grant execute on function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) to authenticated;
grant execute on function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) to authenticated;

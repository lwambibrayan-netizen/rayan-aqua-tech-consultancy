-- Keep SECURITY DEFINER RLS helpers outside the exposed PostgREST schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.project_access_role(uuid) set schema private;
alter function public.project_is_owner(uuid) set schema private;
alter function public.project_owner_user_id(uuid) set schema private;
alter function public.project_can_edit(uuid) set schema private;

create or replace function private.project_access_role(p_project_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.projects p
      where p.id = p_project_id and p.user_id = auth.uid()
    ) then 'owner'
    else (
      select pm.role
      from public.project_members pm
      where pm.project_id = p_project_id
        and pm.user_id = auth.uid()
        and pm.status = 'active'
      limit 1
    )
  end;
$$;

create or replace function private.project_is_owner(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.user_id = auth.uid()
  );
$$;

create or replace function private.project_owner_user_id(p_project_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id
  from public.projects p
  where p.id = p_project_id
    and auth.uid() is not null
    and private.project_access_role(p_project_id) in ('owner', 'editor');
$$;

create or replace function private.project_can_edit(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.project_access_role(p_project_id) in ('owner', 'editor'), false);
$$;

revoke all on function private.project_access_role(uuid) from public, anon, authenticated;
revoke all on function private.project_is_owner(uuid) from public, anon, authenticated;
revoke all on function private.project_owner_user_id(uuid) from public, anon, authenticated;
revoke all on function private.project_can_edit(uuid) from public, anon, authenticated;
grant execute on function private.project_access_role(uuid) to authenticated;
grant execute on function private.project_is_owner(uuid) to authenticated;
grant execute on function private.project_owner_user_id(uuid) to authenticated;
grant execute on function private.project_can_edit(uuid) to authenticated;

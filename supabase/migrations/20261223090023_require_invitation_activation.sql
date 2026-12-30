-- Require explicit invitation activation before any project data is visible.
-- Invited users may read only their own pending membership row so the API can
-- activate it after the user has verified the invitation and signed in.
create or replace function public.project_access_role(p_project_id uuid)
returns text
language sql
stable
security definer
set search_path = public, auth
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

revoke all on function public.project_access_role(uuid) from public, anon;
grant execute on function public.project_access_role(uuid) to authenticated;

alter table public.project_members enable row level security;
drop policy if exists "project members visible to owner or member" on public.project_members;
drop policy if exists "project owners manage members" on public.project_members;

create policy "project team rows visible to owners active members and invitee"
on public.project_members
for select to authenticated
using (
  public.project_is_owner(project_id)
  or public.project_access_role(project_id) is not null
  or (user_id = (select auth.uid()) and status = 'invited')
);

create policy "project owners insert members"
on public.project_members
for insert to authenticated
with check (public.project_is_owner(project_id));

create policy "project owners update members"
on public.project_members
for update to authenticated
using (public.project_is_owner(project_id))
with check (public.project_is_owner(project_id));

create policy "project owners delete members"
on public.project_members
for delete to authenticated
using (public.project_is_owner(project_id));

-- Project Team & Access Management
-- Apply only to an isolated preview Supabase project after review.
create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  invited_email text not null,
  user_id uuid references auth.users(id) on delete set null,
  role text not null check (role in ('viewer','editor')),
  status text not null default 'invited' check (status in ('invited','active','disabled')),
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, invited_email)
);
create index if not exists project_members_user_project_idx on public.project_members(user_id, project_id);
create index if not exists project_members_project_status_idx on public.project_members(project_id, status);

create or replace function public.project_access_role(p_project_id uuid)
returns text language sql stable security definer set search_path = public, auth
as $$
  select case
    when exists (select 1 from public.projects p where p.id = p_project_id and p.user_id = auth.uid()) then 'owner'
    else (select pm.role from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = auth.uid() and pm.status = 'active'
      limit 1)
  end;
$$;
create or replace function public.project_is_owner(p_project_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (select 1 from public.projects p where p.id = p_project_id and p.user_id = auth.uid());
$$;
create or replace function public.project_can_edit(p_project_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select coalesce(public.project_access_role(p_project_id) in ('owner','editor'), false);
$$;

alter table public.project_members enable row level security;
drop policy if exists "project members visible to owner or member" on public.project_members;
drop policy if exists "project owners manage members" on public.project_members;
create policy "project members visible to owner or member" on public.project_members
for select to authenticated using (
  public.project_is_owner(project_id) or user_id = (select auth.uid())
);
create policy "project owners manage members" on public.project_members
for all to authenticated using (public.project_is_owner(project_id))
with check (public.project_is_owner(project_id));

-- Replace owner-only project policies with explicit read/member and owner-write rules.
drop policy if exists "engineers manage own projects" on public.projects;
create policy "project members can read projects" on public.projects
for select to authenticated using (public.project_access_role(id) is not null);
create policy "owners create projects" on public.projects
for insert to authenticated with check (user_id = (select auth.uid()));
create policy "owners update projects" on public.projects
for update to authenticated using (public.project_is_owner(id))
with check (public.project_is_owner(id));
create policy "owners delete projects" on public.projects
for delete to authenticated using (public.project_is_owner(id));

drop policy if exists "engineers manage own project documents" on public.project_documents;
create policy "project members read documents" on public.project_documents
for select to authenticated using (public.project_access_role(project_id) is not null);
create policy "editors write documents" on public.project_documents
for insert to authenticated with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors update documents" on public.project_documents
for update to authenticated using (public.project_can_edit(project_id))
with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors delete documents" on public.project_documents
for delete to authenticated using (public.project_can_edit(project_id));

drop policy if exists "engineers manage own GIS drafts" on public.gis_drafts;
create policy "project members read GIS drafts" on public.gis_drafts
for select to authenticated using (public.project_access_role(project_id) is not null);
create policy "editors insert GIS drafts" on public.gis_drafts
for insert to authenticated with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors update GIS drafts" on public.gis_drafts
for update to authenticated using (public.project_can_edit(project_id))
with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors delete GIS drafts" on public.gis_drafts
for delete to authenticated using (public.project_can_edit(project_id));

drop policy if exists "engineers manage own GIS draft chunks" on public.gis_draft_chunks;
create policy "project members read GIS chunks" on public.gis_draft_chunks
for select to authenticated using (public.project_access_role(project_id) is not null);
create policy "editors insert GIS chunks" on public.gis_draft_chunks
for insert to authenticated with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors update GIS chunks" on public.gis_draft_chunks
for update to authenticated using (public.project_can_edit(project_id))
with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors delete GIS chunks" on public.gis_draft_chunks
for delete to authenticated using (public.project_can_edit(project_id));

-- Calculations follow the same project membership rules.
drop policy if exists "engineers manage own calculations" on public.calculations;
drop policy if exists "users manage own calculations" on public.calculations;
create policy "project members read calculations" on public.calculations
for select to authenticated using (project_id is not null and public.project_access_role(project_id) is not null);
create policy "editors write calculations" on public.calculations
for all to authenticated using (project_id is not null and public.project_can_edit(project_id))
with check (project_id is not null and public.project_can_edit(project_id) and user_id = (select auth.uid()));

-- Project Team & Access Management
-- Apply only to an isolated preview Supabase project after review.
-- New public-schema functions default to no API access; grant only the roles used below.
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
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
create unique index if not exists project_members_project_email_lower_uidx
  on public.project_members(project_id, lower(invited_email));

create or replace function public.enforce_project_member_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.project_id::text, 0));
  select count(*) into v_count from public.project_members where project_id = new.project_id;
  if v_count >= 4 then raise exception 'A project can have no more than five people including its owner.'; end if;
  return new;
end;
$$;
drop trigger if exists project_member_limit_before_insert on public.project_members;
create trigger project_member_limit_before_insert
before insert on public.project_members
for each row execute function public.enforce_project_member_limit();
grant select on public.project_members to authenticated;
grant all on public.project_members to service_role;

create or replace function public.project_access_role(p_project_id uuid)
returns text language sql stable security definer set search_path = public, auth
as $$
  select case
    when exists (select 1 from public.projects p where p.id = p_project_id and p.user_id = auth.uid()) then 'owner'
    else (select pm.role from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = auth.uid() and pm.status in ('active','invited')
      limit 1)
  end;
$$;
create or replace function public.project_is_owner(p_project_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (select 1 from public.projects p where p.id = p_project_id and p.user_id = auth.uid());
$$;
create or replace function public.project_owner_user_id(p_project_id uuid)
returns uuid language sql stable security definer set search_path = public, auth
as $$
  select p.user_id from public.projects p
  where p.id = p_project_id
    and auth.uid() is not null
    and public.project_access_role(p_project_id) in ('owner', 'editor');
$$;
create or replace function public.project_can_edit(p_project_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select coalesce(public.project_access_role(p_project_id) in ('owner','editor'), false);
$$;

revoke all on function public.enforce_project_member_limit() from public, anon, authenticated, service_role;
revoke all on function public.project_access_role(uuid) from public, anon;
revoke all on function public.project_is_owner(uuid) from public, anon;
revoke all on function public.project_owner_user_id(uuid) from public, anon;
revoke all on function public.project_can_edit(uuid) from public, anon;
grant execute on function public.project_access_role(uuid) to authenticated;
grant execute on function public.project_is_owner(uuid) to authenticated;
grant execute on function public.project_owner_user_id(uuid) to authenticated;
grant execute on function public.project_can_edit(uuid) to authenticated;

alter table public.project_members enable row level security;
drop policy if exists "project members visible to owner or member" on public.project_members;
drop policy if exists "project owners manage members" on public.project_members;
create policy "project members visible to owner or member" on public.project_members
for select to authenticated using (
  public.project_is_owner(project_id) or public.project_access_role(project_id) is not null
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
create policy "editors update projects" on public.projects
for update to authenticated using (public.project_can_edit(id))
with check (public.project_can_edit(id) and user_id = public.project_owner_user_id(id));
create policy "owners delete projects" on public.projects
for delete to authenticated using (public.project_is_owner(id));

drop policy if exists "engineers manage own project documents" on public.project_documents;
create policy "project members read documents" on public.project_documents
for select to authenticated using (public.project_access_role(project_id) is not null);
create policy "editors write documents" on public.project_documents
for insert to authenticated with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors update documents" on public.project_documents
for update to authenticated using (public.project_can_edit(project_id))
with check (public.project_can_edit(project_id));
create policy "editors delete documents" on public.project_documents
for delete to authenticated using (public.project_can_edit(project_id));

drop policy if exists "engineers manage own GIS drafts" on public.gis_drafts;
create policy "project members read GIS drafts" on public.gis_drafts
for select to authenticated using (public.project_access_role(project_id) is not null);
create policy "editors insert GIS drafts" on public.gis_drafts
for insert to authenticated with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors update GIS drafts" on public.gis_drafts
for update to authenticated using (public.project_can_edit(project_id))
with check (public.project_can_edit(project_id));
create policy "editors delete GIS drafts" on public.gis_drafts
for delete to authenticated using (public.project_can_edit(project_id));

drop policy if exists "engineers manage own GIS draft chunks" on public.gis_draft_chunks;
create policy "project members read GIS chunks" on public.gis_draft_chunks
for select to authenticated using (public.project_access_role(project_id) is not null);
create policy "editors insert GIS chunks" on public.gis_draft_chunks
for insert to authenticated with check (public.project_can_edit(project_id) and user_id = (select auth.uid()));
create policy "editors update GIS chunks" on public.gis_draft_chunks
for update to authenticated using (public.project_can_edit(project_id))
with check (public.project_can_edit(project_id));
create policy "editors delete GIS chunks" on public.gis_draft_chunks
for delete to authenticated using (public.project_can_edit(project_id));

-- Some deployments store calculations in project_documents rather than a
-- dedicated calculations table. Apply these policies only where that optional
-- legacy table exists with the expected ownership columns.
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
    execute 'drop policy if exists "engineers manage own calculations" on public.calculations';
    execute 'drop policy if exists "users manage own calculations" on public.calculations';
    execute 'create policy "project members read calculations" on public.calculations
      for select to authenticated using (project_id is not null and public.project_access_role(project_id) is not null)';
    execute 'create policy "editors insert calculations" on public.calculations
      for insert to authenticated with check (project_id is not null and public.project_can_edit(project_id) and user_id = (select auth.uid()))';
    execute 'create policy "editors update calculations" on public.calculations
      for update to authenticated using (project_id is not null and public.project_can_edit(project_id))
      with check (project_id is not null and public.project_can_edit(project_id))';
    execute 'create policy "editors delete calculations" on public.calculations
      for delete to authenticated using (project_id is not null and public.project_can_edit(project_id))';
    execute 'create policy "users manage standalone calculations" on public.calculations
      for all to authenticated using (project_id is null and user_id = (select auth.uid()))
      with check (project_id is null and user_id = (select auth.uid()))';
  end if;
end;
$$;

-- Large GIS draft uploads must be usable by any editor on the project,
-- not only by the engineer who originally created the draft.
create or replace function public.store_gis_draft_chunk(
  p_draft_id uuid, p_revision_id uuid, p_chunk_index integer,
  p_chunk_count integer, p_total_bytes bigint, p_payload text
) returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_project_id uuid;
  v_active_revision uuid;
  v_existing_bytes bigint := 0;
  v_account_bytes bigint := 0;
  v_active_revision_bytes bigint := 0;
  v_revision_bytes bigint := 0;
  v_new_bytes integer := octet_length(p_payload);
begin
  if v_user_id is null then raise exception 'Authentication required.'; end if;
  if p_chunk_count < 1 or p_chunk_count > 500 or p_chunk_index < 0 or p_chunk_index >= p_chunk_count then raise exception 'Invalid GIS chunk sequence.'; end if;
  if p_total_bytes < 1 or p_total_bytes > 52428800 or v_new_bytes < 1 or v_new_bytes > 550000 then raise exception 'GIS draft exceeds the 50 MB per-draft or chunk-size limit.'; end if;
  select project_id into v_project_id from public.gis_drafts where id = p_draft_id;
  if v_project_id is null or not public.project_can_edit(v_project_id) then raise exception 'GIS draft not found or edit permission denied.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  select case when data->>'__gisStorage' = 'chunked-v1' then nullif(data->>'revisionId', '')::uuid else null end
    into v_active_revision from public.gis_drafts where id = p_draft_id;
  if v_active_revision is not null then
    select coalesce(sum(byte_length), 0) into v_active_revision_bytes
    from public.gis_draft_chunks where draft_id = p_draft_id and revision_id = v_active_revision and user_id = v_user_id;
  end if;
  if p_chunk_index = 0 then
    delete from public.gis_draft_chunks where draft_id = p_draft_id and revision_id <> p_revision_id
      and (v_active_revision is null or revision_id <> v_active_revision);
  elsif not exists (select 1 from public.gis_draft_chunks where draft_id = p_draft_id and revision_id = p_revision_id and chunk_index = 0) then
    raise exception 'Upload the first GIS chunk before the remaining chunks.';
  end if;
  select byte_length into v_existing_bytes from public.gis_draft_chunks
    where draft_id = p_draft_id and revision_id = p_revision_id and chunk_index = p_chunk_index and user_id = v_user_id;
  select coalesce(sum(byte_length), 0) into v_account_bytes from public.gis_draft_chunks where user_id = v_user_id;
  select coalesce(sum(byte_length), 0) into v_revision_bytes from public.gis_draft_chunks where draft_id = p_draft_id and revision_id = p_revision_id;
  if v_revision_bytes - coalesce(v_existing_bytes, 0) + v_new_bytes > p_total_bytes then raise exception 'GIS chunk data exceeds the declared draft size.'; end if;
  if v_account_bytes - coalesce(v_active_revision_bytes, 0) - coalesce(v_existing_bytes, 0) + v_new_bytes > 125829120 then raise exception 'This account has reached its 120 MB GIS cloud-storage budget. Export a GeoPackage backup or remove an old GIS draft.'; end if;
  if exists (select 1 from public.gis_draft_chunks where draft_id = p_draft_id and revision_id = p_revision_id and (chunk_count <> p_chunk_count or total_bytes <> p_total_bytes)) then raise exception 'GIS chunk manifest does not match the active upload.'; end if;
  insert into public.gis_draft_chunks (draft_id,user_id,project_id,revision_id,chunk_index,chunk_count,total_bytes,payload,byte_length)
  values (p_draft_id,v_user_id,v_project_id,p_revision_id,p_chunk_index,p_chunk_count,p_total_bytes,p_payload,v_new_bytes)
  on conflict (draft_id,revision_id,chunk_index) do update set payload=excluded.payload,byte_length=excluded.byte_length;
end;
$function$;

revoke all on function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) from public, anon;
grant execute on function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) to authenticated;

create or replace function public.complete_gis_draft_revision(
  p_draft_id uuid, p_revision_id uuid, p_chunk_count integer,
  p_total_bytes bigint, p_name text default null
) returns table(id uuid, version integer, updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_project_id uuid;
  v_count integer;
  v_min integer;
  v_max integer;
  v_bytes bigint;
begin
  if v_user_id is null then raise exception 'Authentication required.'; end if;
  select d.project_id into v_project_id from public.gis_drafts d where d.id=p_draft_id;
  if v_project_id is null or not public.project_can_edit(v_project_id) then raise exception 'GIS draft not found or edit permission denied.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text,0));
  select count(*),min(chunk_index),max(chunk_index),coalesce(sum(byte_length),0)
    into v_count,v_min,v_max,v_bytes from public.gis_draft_chunks
    where draft_id=p_draft_id and revision_id=p_revision_id;
  if v_count<>p_chunk_count or v_min<>0 or v_max<>p_chunk_count-1 or v_bytes<>p_total_bytes then raise exception 'GIS draft upload is incomplete or its size does not match. Retry the save.'; end if;
  update public.gis_drafts d set data=jsonb_build_object('__gisStorage','chunked-v1','revisionId',p_revision_id::text,'chunkCount',p_chunk_count,'totalBytes',p_total_bytes),
    name=coalesce(nullif(trim(p_name),''),d.name),version=d.version+1,updated_at=now()
    where d.id=p_draft_id returning d.id,d.version,d.updated_at into id,version,updated_at;
  if id is null then raise exception 'GIS draft not found.'; end if;
  delete from public.gis_draft_chunks where draft_id=p_draft_id and revision_id<>p_revision_id;
  return next;
end;
$function$;

revoke all on function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) from public, anon;
grant execute on function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) to authenticated;

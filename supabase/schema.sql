-- Run in the Supabase SQL editor. Authenticated users can only access rows whose
-- user_id equals their verified Supabase auth.uid(). API requests use the caller's
-- JWT and the anon key; there is deliberately no service-role-key bypass.
create extension if not exists pgcrypto;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  location text not null default '',
  project_type text not null default 'Water supply',
  client text not null default '',
  status text not null default 'Planning' check (status in ('Planning','In progress','On hold','Completed')),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_user_updated_idx on public.projects(user_id, updated_at desc);

create table if not exists public.project_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('hydraulic','boq','report','drawing','gis','calculations','irrigation')),
  data jsonb not null,
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  unique(project_id, kind)
);
create index if not exists project_documents_user_project_idx on public.project_documents(user_id, project_id);

create table if not exists public.gis_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  data jsonb not null,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists gis_drafts_user_project_updated_idx on public.gis_drafts(user_id, project_id, updated_at desc);

alter table public.projects enable row level security;
alter table public.project_documents enable row level security;
alter table public.gis_drafts enable row level security;

create policy "engineers manage own projects" on public.projects for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "engineers manage own project documents" on public.project_documents for all to authenticated using (
  user_id = (select auth.uid()) and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
) with check (
  user_id = (select auth.uid()) and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
);
create policy "engineers manage own GIS drafts" on public.gis_drafts for all to authenticated using (
  user_id = (select auth.uid()) and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
) with check (
  user_id = (select auth.uid()) and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
);

grant select, insert, update, delete on public.projects, public.project_documents, public.gis_drafts to authenticated;

-- Large GIS drafts are stored as versioned UTF-8 text chunks. The per-project
-- cap intentionally reserves most of the Supabase Free database for other data.
create table if not exists public.gis_draft_chunks (
  draft_id uuid not null references public.gis_drafts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  revision_id uuid not null,
  chunk_index integer not null check (chunk_index >= 0),
  chunk_count integer not null check (chunk_count between 1 and 500),
  total_bytes bigint not null check (total_bytes between 1 and 52428800),
  payload text not null,
  byte_length integer not null check (byte_length between 1 and 550000),
  check (chunk_index < chunk_count),
  check (byte_length <= total_bytes),
  check (byte_length = octet_length(payload)),
  created_at timestamptz not null default now(),
  primary key (draft_id, revision_id, chunk_index)
);
create index if not exists gis_draft_chunks_project_idx
  on public.gis_draft_chunks(user_id, project_id, draft_id);
alter table public.gis_draft_chunks enable row level security;

drop policy if exists "engineers manage own GIS draft chunks" on public.gis_draft_chunks;
create policy "engineers manage own GIS draft chunks" on public.gis_draft_chunks
  for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.gis_drafts d
      where d.id = gis_draft_chunks.draft_id and d.user_id = (select auth.uid()) and d.project_id = gis_draft_chunks.project_id
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.gis_drafts d
      where d.id = draft_id and d.user_id = (select auth.uid()) and d.project_id = project_id
    )
  );
grant select, insert, update, delete on public.gis_draft_chunks to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.enforce_gis_draft_chunk_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_existing_bytes bigint := 0;
begin
  if v_user_id is null or new.user_id <> v_user_id then
    raise exception 'Authentication required for GIS chunk storage.';
  end if;
  if new.byte_length <> octet_length(new.payload) or new.byte_length > new.total_bytes then
    raise exception 'GIS chunk byte length does not match its payload or manifest.';
  end if;
  if not exists (
    select 1 from public.gis_drafts d
    where d.id = new.draft_id and d.user_id = v_user_id and d.project_id = new.project_id
  ) then
    raise exception 'GIS draft not found or not owned by the current user.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  if exists (
    select 1 from public.gis_draft_chunks c
    where c.draft_id = new.draft_id and c.revision_id = new.revision_id
      and (c.chunk_count <> new.chunk_count or c.total_bytes <> new.total_bytes)
  ) then
    raise exception 'GIS chunk manifest does not match the other chunks in this revision.';
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(sum(c.byte_length), 0) into v_existing_bytes
    from public.gis_draft_chunks c
    where c.user_id = v_user_id
      and not (c.draft_id = old.draft_id and c.revision_id = old.revision_id and c.chunk_index = old.chunk_index);
  else
    select coalesce(sum(c.byte_length), 0) into v_existing_bytes
    from public.gis_draft_chunks c
    where c.user_id = v_user_id;
  end if;

  if v_existing_bytes + new.byte_length > 125829120 then
    raise exception 'This account has reached its 120 MB GIS cloud-storage budget.';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_gis_draft_chunk_quota on public.gis_draft_chunks;
create trigger enforce_gis_draft_chunk_quota
before insert or update on public.gis_draft_chunks
for each row execute function private.enforce_gis_draft_chunk_quota();

create or replace function public.store_gis_draft_chunk(
  p_draft_id uuid,
  p_revision_id uuid,
  p_chunk_index integer,
  p_chunk_count integer,
  p_total_bytes bigint,
  p_payload text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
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
  if p_chunk_count < 1 or p_chunk_count > 500 or p_chunk_index < 0 or p_chunk_index >= p_chunk_count then
    raise exception 'Invalid GIS chunk sequence.';
  end if;
  if p_total_bytes < 1 or p_total_bytes > 52428800 or v_new_bytes < 1 or v_new_bytes > 550000 then
    raise exception 'GIS draft exceeds the 50 MB per-draft or chunk-size limit.';
  end if;

  select d.project_id into v_project_id
  from public.gis_drafts as d
  where d.id = p_draft_id and d.user_id = v_user_id;
  if v_project_id is null then raise exception 'GIS draft not found.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select case when data->>'__gisStorage' = 'chunked-v1' then nullif(data->>'revisionId', '')::uuid else null end
    into v_active_revision
  from public.gis_drafts where id = p_draft_id and user_id = v_user_id;

  if v_active_revision is not null then
    select coalesce(sum(byte_length), 0) into v_active_revision_bytes
    from public.gis_draft_chunks where draft_id = p_draft_id and revision_id = v_active_revision;
  end if;

  if p_chunk_index = 0 then
    delete from public.gis_draft_chunks
    where draft_id = p_draft_id
      and revision_id <> p_revision_id
      and (v_active_revision is null or revision_id <> v_active_revision);
  elsif not exists (
    select 1 from public.gis_draft_chunks
    where draft_id = p_draft_id and revision_id = p_revision_id and chunk_index = 0
  ) then
    raise exception 'Upload the first GIS chunk before the remaining chunks.';
  end if;

  select byte_length into v_existing_bytes
  from public.gis_draft_chunks
  where draft_id = p_draft_id and revision_id = p_revision_id and chunk_index = p_chunk_index;

  select coalesce(sum(byte_length), 0) into v_account_bytes
  from public.gis_draft_chunks where user_id = v_user_id;

  select coalesce(sum(byte_length), 0) into v_revision_bytes
  from public.gis_draft_chunks where draft_id = p_draft_id and revision_id = p_revision_id;

  if v_revision_bytes - coalesce(v_existing_bytes, 0) + v_new_bytes > p_total_bytes then
    raise exception 'GIS chunk data exceeds the declared draft size.';
  end if;
  if v_account_bytes - coalesce(v_active_revision_bytes, 0) - coalesce(v_existing_bytes, 0) + v_new_bytes > 125829120 then
    raise exception 'This account has reached its 120 MB GIS cloud-storage budget. Export a GeoPackage backup or remove an old GIS draft.';
  end if;

  if exists (
    select 1 from public.gis_draft_chunks
    where draft_id = p_draft_id and revision_id = p_revision_id
      and (chunk_count <> p_chunk_count or total_bytes <> p_total_bytes)
  ) then raise exception 'GIS chunk manifest does not match the active upload.'; end if;

  insert into public.gis_draft_chunks (
    draft_id, user_id, project_id, revision_id, chunk_index,
    chunk_count, total_bytes, payload, byte_length
  ) values (
    p_draft_id, v_user_id, v_project_id, p_revision_id, p_chunk_index,
    p_chunk_count, p_total_bytes, p_payload, v_new_bytes
  )
  on conflict (draft_id, revision_id, chunk_index) do update
    set payload = excluded.payload, byte_length = excluded.byte_length;
end;
$$;

create or replace function public.complete_gis_draft_revision(
  p_draft_id uuid,
  p_revision_id uuid,
  p_chunk_count integer,
  p_total_bytes bigint,
  p_name text default null
) returns table (id uuid, version integer, updated_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_project_id uuid;
  v_count integer;
  v_min integer;
  v_max integer;
  v_bytes bigint;
begin
  if v_user_id is null then raise exception 'Authentication required.'; end if;
  select d.project_id into v_project_id
  from public.gis_drafts as d where d.id = p_draft_id and d.user_id = v_user_id;
  if v_project_id is null then raise exception 'GIS draft not found.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select count(*), min(chunk_index), max(chunk_index), coalesce(sum(byte_length), 0)
    into v_count, v_min, v_max, v_bytes
  from public.gis_draft_chunks
  where draft_id = p_draft_id and revision_id = p_revision_id and user_id = v_user_id;

  if v_count <> p_chunk_count or v_min <> 0 or v_max <> p_chunk_count - 1 or v_bytes <> p_total_bytes then
    raise exception 'GIS draft upload is incomplete or its size does not match. Retry the save.';
  end if;

  update public.gis_drafts d
    set data = jsonb_build_object(
      '__gisStorage', 'chunked-v1',
      'revisionId', p_revision_id::text,
      'chunkCount', p_chunk_count,
      'totalBytes', p_total_bytes
    ),
    name = coalesce(nullif(trim(p_name), ''), d.name),
    version = d.version + 1,
    updated_at = now()
  where d.id = p_draft_id and d.user_id = v_user_id
  returning d.id, d.version, d.updated_at into id, version, updated_at;

  if id is null then raise exception 'GIS draft not found.'; end if;

  delete from public.gis_draft_chunks
  where draft_id = p_draft_id and revision_id <> p_revision_id;

  return next;
end;
$$;

revoke all on function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) from public;
revoke all on function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) from public;
grant execute on function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) to authenticated;
grant execute on function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) to authenticated;


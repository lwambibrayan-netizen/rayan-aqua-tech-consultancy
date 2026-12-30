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

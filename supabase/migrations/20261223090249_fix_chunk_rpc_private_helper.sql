-- Keep the exposed GIS chunk RPCs compatible with private project RLS helpers.
create or replace function public.complete_gis_draft_revision(
 p_draft_id uuid,p_revision_id uuid,p_chunk_count integer,p_total_bytes bigint,p_name text default null
) returns table(id uuid,version integer,updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $function$
declare
 v_user_id uuid := (select auth.uid()); v_project_id uuid; v_count integer; v_min integer; v_max integer; v_bytes bigint;
begin
 if v_user_id is null then raise exception 'Authentication required.'; end if;
 select d.project_id into v_project_id from public.gis_drafts d where d.id=p_draft_id;
 if v_project_id is null or not private.project_can_edit(v_project_id) then raise exception 'GIS draft not found or edit permission denied.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_user_id::text,0));
 select count(*),min(chunk_index),max(chunk_index),coalesce(sum(byte_length),0)
 into v_count,v_min,v_max,v_bytes from public.gis_draft_chunks where draft_id=p_draft_id and revision_id=p_revision_id;
 if v_count<>p_chunk_count or v_min<>0 or v_max<>p_chunk_count-1 or v_bytes<>p_total_bytes then raise exception 'GIS draft upload is incomplete or its size does not match. Retry the save.'; end if;
 update public.gis_drafts d set data=jsonb_build_object('__gisStorage','chunked-v1','revisionId',p_revision_id::text,'chunkCount',p_chunk_count,'totalBytes',p_total_bytes),
 name=coalesce(nullif(trim(p_name),''),d.name),version=d.version+1,updated_at=now()
 where d.id=p_draft_id returning d.id,d.version,d.updated_at into id,version,updated_at;
 if id is null then raise exception 'GIS draft not found.'; end if;
 delete from public.gis_draft_chunks where draft_id=p_draft_id and revision_id<>p_revision_id;
 return next;
end;
$function$;

create or replace function public.store_gis_draft_chunk(
 p_draft_id uuid,p_revision_id uuid,p_chunk_index integer,p_chunk_count integer,p_total_bytes bigint,p_payload text
) returns void
language plpgsql security definer set search_path = ''
as $function$
declare
 v_user_id uuid := (select auth.uid()); v_project_id uuid; v_active_revision uuid;
 v_existing_bytes bigint := 0; v_account_bytes bigint := 0; v_active_revision_bytes bigint := 0;
 v_revision_bytes bigint := 0; v_new_bytes integer := octet_length(p_payload);
begin
 if v_user_id is null then raise exception 'Authentication required.'; end if;
 if p_chunk_count < 1 or p_chunk_count > 500 or p_chunk_index < 0 or p_chunk_index >= p_chunk_count then raise exception 'Invalid GIS chunk sequence.'; end if;
 if p_total_bytes < 1 or p_total_bytes > 52428800 or v_new_bytes < 1 or v_new_bytes > 550000 then raise exception 'GIS draft exceeds the 50 MB per-draft or chunk-size limit.'; end if;
 select project_id into v_project_id from public.gis_drafts where id=p_draft_id;
 if v_project_id is null or not private.project_can_edit(v_project_id) then raise exception 'GIS draft not found or edit permission denied.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_user_id::text,0));
 select case when data->>'__gisStorage'='chunked-v1' then nullif(data->>'revisionId','')::uuid else null end
 into v_active_revision from public.gis_drafts where id=p_draft_id;
 if v_active_revision is not null then
  select coalesce(sum(byte_length),0) into v_active_revision_bytes from public.gis_draft_chunks
  where draft_id=p_draft_id and revision_id=v_active_revision and user_id=v_user_id;
 end if;
 if p_chunk_index=0 then
  delete from public.gis_draft_chunks where draft_id=p_draft_id and revision_id<>p_revision_id
  and (v_active_revision is null or revision_id<>v_active_revision);
 elsif not exists(select 1 from public.gis_draft_chunks where draft_id=p_draft_id and revision_id=p_revision_id and chunk_index=0) then
  raise exception 'Upload the first GIS chunk before the remaining chunks.';
 end if;
 select byte_length into v_existing_bytes from public.gis_draft_chunks
 where draft_id=p_draft_id and revision_id=p_revision_id and chunk_index=p_chunk_index and user_id=v_user_id;
 select coalesce(sum(byte_length),0) into v_account_bytes from public.gis_draft_chunks where user_id=v_user_id;
 select coalesce(sum(byte_length),0) into v_revision_bytes from public.gis_draft_chunks where draft_id=p_draft_id and revision_id=p_revision_id;
 if v_revision_bytes-coalesce(v_existing_bytes,0)+v_new_bytes>p_total_bytes then raise exception 'GIS chunk data exceeds the declared draft size.'; end if;
 if v_account_bytes-coalesce(v_active_revision_bytes,0)-coalesce(v_existing_bytes,0)+v_new_bytes>125829120 then raise exception 'This account has reached its 120 MB GIS cloud-storage budget. Export a GeoPackage backup or remove an old GIS draft.'; end if;
 if exists(select 1 from public.gis_draft_chunks where draft_id=p_draft_id and revision_id=p_revision_id and (chunk_count<>p_chunk_count or total_bytes<>p_total_bytes)) then raise exception 'GIS chunk manifest does not match the active upload.'; end if;
 insert into public.gis_draft_chunks(draft_id,user_id,project_id,revision_id,chunk_index,chunk_count,total_bytes,payload,byte_length)
 values(p_draft_id,v_user_id,v_project_id,p_revision_id,p_chunk_index,p_chunk_count,p_total_bytes,p_payload,v_new_bytes)
 on conflict(draft_id,revision_id,chunk_index) do update set payload=excluded.payload,byte_length=excluded.byte_length;
end;
$function$;
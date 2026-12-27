-- Align Preview with the already-established Production project/GIS integrity guards.
-- Idempotent trigger creation allows this migration to be applied safely in both
-- environments without dropping existing triggers or changing stored project data.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS client text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS client_name text;

CREATE OR REPLACE FUNCTION private.enforce_gis_draft_chunk_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.sync_rayanaqua_project_legacy_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog'
AS $function$
begin
  if TG_OP = 'INSERT' then
    if coalesce(nullif(btrim(NEW.title), ''), '') = '' then NEW.title := coalesce(nullif(btrim(NEW.name), ''), 'Untitled project'); end if;
    NEW.name := NEW.title;
    if coalesce(NEW.client, '') = '' and NEW.client_name is not null then NEW.client := NEW.client_name; end if;
    NEW.client_name := NEW.client;
  else
    if NEW.title is distinct from OLD.title then NEW.name := NEW.title;
    elsif NEW.name is distinct from OLD.name then NEW.title := NEW.name;
    end if;
    if NEW.client is distinct from OLD.client then NEW.client_name := NEW.client;
    elsif NEW.client_name is distinct from OLD.client_name then NEW.client := coalesce(NEW.client_name, '');
    end if;
  end if;
  return NEW;
end;
$function$;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.gis_draft_chunks'::regclass
      AND tgname = 'enforce_gis_draft_chunk_quota'
      AND NOT tgisinternal
  ) THEN
    EXECUTE 'CREATE TRIGGER enforce_gis_draft_chunk_quota
      BEFORE INSERT OR UPDATE ON public.gis_draft_chunks
      FOR EACH ROW EXECUTE FUNCTION private.enforce_gis_draft_chunk_quota()';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.projects'::regclass
      AND tgname = 'sync_rayanaqua_project_legacy_fields'
      AND NOT tgisinternal
  ) THEN
    EXECUTE 'CREATE TRIGGER sync_rayanaqua_project_legacy_fields
      BEFORE INSERT OR UPDATE ON public.projects
      FOR EACH ROW EXECUTE FUNCTION public.sync_rayanaqua_project_legacy_fields()';
  END IF;
END;
$migration$;

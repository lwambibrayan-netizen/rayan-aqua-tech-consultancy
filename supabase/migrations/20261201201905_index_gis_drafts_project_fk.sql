-- Index the GIS draft project foreign key for efficient project deletes
-- and lookups by project_id. Applied as migration 20261201201905.
CREATE INDEX IF NOT EXISTS gis_drafts_project_id_idx
  ON public.gis_drafts(project_id);

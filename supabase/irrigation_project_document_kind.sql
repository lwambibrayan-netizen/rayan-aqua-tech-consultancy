-- Adds a project-scoped document kind for AquaIrrigation. Existing project documents are preserved.
alter table public.project_documents drop constraint if exists project_documents_kind_check;
alter table public.project_documents add constraint project_documents_kind_check
  check (kind in ('hydraulic','boq','report','drawing','gis','calculations','irrigation'));

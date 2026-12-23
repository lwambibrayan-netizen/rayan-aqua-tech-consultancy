-- These GIS chunk RPCs already enforce auth.uid(), private project-role checks,
-- and row-level policies. Run them as the caller so RLS remains the final authority.
alter function public.store_gis_draft_chunk(uuid, uuid, integer, integer, bigint, text) security invoker;
alter function public.complete_gis_draft_revision(uuid, uuid, integer, bigint, text) security invoker;

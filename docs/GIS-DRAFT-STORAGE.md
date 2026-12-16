# GIS draft storage: zero-cost hybrid

## Cloud storage design

- Small GIS drafts continue to use the existing `public.gis_drafts.data` JSONB format.
- Large drafts use a versioned `public.gis_draft_chunks` table. Each upload is staged under a revision ID and becomes the active draft only after the database completion function verifies every chunk and the total UTF-8 byte count.
- The two public RPC functions execute as the caller and rely on RLS. A narrowly scoped trigger function in the non-exposed `private` schema uses `SECURITY DEFINER` only to validate ownership, payload size and the aggregate quota; it checks `auth.uid()` explicitly and uses an empty search path. No service-role key is used.
- The chunk protocol supports up to 50 MB per draft and enforces a 120 MB aggregate GIS cloud-storage budget per account. This is a conservative application quota, not an entitlement to use the entire Supabase Free database.
- The measured database size at implementation time was approximately 12 MB. The Supabase Free database limit is 500 MB, shared by all AquaCAD tables. Leave substantial headroom for project documents, hydraulic data, indexes and future growth.

## Local and portable storage

- Before updating an existing cloud draft, the workspace attempts to save a browser IndexedDB backup. When creating a new draft, it falls back to a device-only IndexedDB draft if the cloud save fails.
- If cloud creation fails, AquaCAD can retain the draft as a device-only draft in IndexedDB.
- If cloud access is unavailable, the workspace attempts to restore the latest local browser backup.
- GeoPackage (GPKG) import/export remains the portable GIS-native route for vector layers, geometries and attributes.
- Raster previews held in the browser are not automatically embedded in the current vector GeoPackage export. Keep original GeoTIFF/source files separately.

## Important limits and safety

- IndexedDB is local to one browser profile and device. It is not cloud synchronization and can be cleared by browser cleanup, profile reset or device loss.
- Browser quota is controlled by the browser and device; AquaCAD does not promise a fixed local-storage allowance.
- The cloud limit is 50 MB per draft and 120 MB aggregate per account. If a project exceeds it, export a GeoPackage backup or split the data into separate datasets.
- The additive migration `gis_draft_chunk_storage` and corrective migration `gis_draft_chunk_completion_fix` were applied to the existing Supabase project on 2026-12-16. The application code is still isolated on the feature branch and has not been deployed. Do not rerun the full baseline schema against an existing database.
- Before applying the migrations, an internal snapshot of all four existing GIS drafts and their column definitions was created in the non-exposed `gis_backup` schema and verified against the live rows. This is an in-database rollback snapshot, **not an off-site disaster-recovery backup**. Supabase Free does not provide automatic daily backups; export and retain an off-site database dump before any future destructive changes.
- Existing GIS drafts remain in the legacy JSONB format and are read without destructive migration. Their data is only converted to chunked storage when a user saves a large updated version.
- Do not delete or rewrite existing cloud drafts as part of the client-side backup change.

## Deployment and verification

- Application changes are isolated on `feature/gis-draft-storage`.
- The additive database migrations are applied to the existing Supabase project; no existing GIS draft data was rewritten or deleted.
- No application preview was approved or shared, and no production application deployment was performed. The permanent preview alias was not reassigned.
- Database smoke tests verified authenticated chunk save/finalization, rollback, quota-trigger rejection of invalid chunk metadata, and isolation from an unrelated identity.
- Still required before release: end-to-end browser verification against the deployed branch code, interrupted-upload recovery, large draft reopen/save through the API, GeoPackage export, and GIS-to-EPANET compatibility.

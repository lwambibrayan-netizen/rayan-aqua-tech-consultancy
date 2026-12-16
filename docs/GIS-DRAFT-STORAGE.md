# GIS draft storage: zero-cost hybrid

## Cloud storage design

- Small GIS drafts continue to use the existing `public.gis_drafts.data` JSONB format.
- Large drafts use a versioned `public.gis_draft_chunks` table. Each upload is staged under a revision ID and becomes the active draft only after the database completion function verifies every chunk and the total UTF-8 byte count.
- The database functions use the caller's authenticated Supabase identity and RLS. They do not use the service-role key or bypass row-level security.
- The chunk protocol supports up to 50 MB per draft and enforces a 120 MB aggregate GIS cloud-storage budget per account. This is a conservative application quota, not an entitlement to use the entire Supabase Free database.
- The measured database size at implementation time was approximately 12 MB. The Supabase Free database limit is 500 MB, shared by all AquaCAD tables. Leave substantial headroom for project documents, hydraulic data, indexes and future growth.

## Local and portable storage

- Each cloud draft is backed up to browser IndexedDB before manual or automatic cloud updates.
- If cloud creation fails, AquaCAD can retain the draft as a device-only draft in IndexedDB.
- If cloud access is unavailable, the workspace attempts to restore the latest local browser backup.
- GeoPackage (GPKG) import/export remains the portable GIS-native route for vector layers, geometries and attributes.
- Raster previews held in the browser are not automatically embedded in the current vector GeoPackage export. Keep original GeoTIFF/source files separately.

## Important limits and safety

- IndexedDB is local to one browser profile and device. It is not cloud synchronization and can be cleared by browser cleanup, profile reset or device loss.
- Browser quota is controlled by the browser and device; AquaCAD does not promise a fixed local-storage allowance.
- The cloud limit is 50 MB per draft and 120 MB aggregate per account. If a project exceeds it, export a GeoPackage backup or split the data into separate datasets.
- The standalone additive SQL is in `supabase/gis_draft_chunks_migration.sql` (and the baseline schema is updated in `supabase/schema.sql`). It has been added to the feature branch but **has not been applied to the live Supabase database**. Large cloud synchronization remains unavailable until the migration is reviewed, backed up and explicitly approved for application. Do not rerun the full baseline schema against an existing database.
- Existing GIS drafts remain in the legacy JSONB format and are read without destructive migration. Their data is only converted to chunked storage when a user saves a large updated version.
- Do not delete or rewrite existing cloud drafts as part of the client-side backup change.

## Deployment and verification

- Development is isolated on `feature/gis-draft-storage`.
- No production database schema changes are applied.
- No production deployment is authorized by this work.
- Test chunk boundaries, Unicode round-trips, RLS isolation, partial-upload recovery, atomic revision promotion, quota enforcement, legacy draft loading, GeoPackage export and GIS-to-EPANET compatibility before preview or production release.

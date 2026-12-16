# GIS draft storage: zero-cost hybrid

## Current implementation

- Existing cloud GIS drafts remain in the existing Supabase `gis_drafts` table. No production database schema is changed by this branch.
- Each cloud draft is backed up to browser IndexedDB before a manual or automatic cloud update is attempted.
- If creating a cloud draft fails, AquaCAD creates a device-only draft in IndexedDB so the working GIS data is not discarded.
- Device-only drafts are listed separately and can be reopened or explicitly deleted.
- If cloud access is unavailable, the workspace attempts to restore the latest local browser backup.
- Existing GeoPackage (GPKG) import/export remains the portable vector-data path. GeoPackage exports should be used as independent backups and for moving vector layers between machines.

## Important limitations

- IndexedDB is local to one browser profile and device. It is not cloud synchronization and can be cleared by browser storage cleanup, profile reset, or device loss.
- Browser quota is controlled by the browser and device; AquaCAD must not promise a fixed 250 MB allowance.
- The current Supabase API still has its existing 900 KB per-draft JSON payload limit. A local backup prevents loss on the current device but does not increase the cloud limit.
- The current GeoPackage export path exports vector features. Raster layers embedded as browser image previews are not automatically packaged into that vector export; keep the original GeoTIFF/source file as a separate backup.
- Do not delete or rewrite existing cloud drafts as part of this client-side storage change.

## Next server-side stage

A separate, reviewed Supabase migration and chunked API protocol are required to raise the cloud synchronization limit safely. That work must include row-level security, ownership checks, atomic replacement/versioning, per-project quotas based on measured database headroom, and tests for legacy-draft compatibility. The migration must be applied only after explicit approval and a verified backup; this branch does not apply it to the live database.

# Windows Desktop Release and Update Contract

## User experience
RayanAqua checks for releases when online and displays an in-app notification. The user can open Release Centre, review release notes, choose Download, and install immediately or later. Downloading can occur in the background. The app must ask the user to save/close active work before applying an update.

## Update integrity
- Only accept update manifests from the configured HTTPS release origin.
- Verify the manifest signature using a public key embedded in the installed application.
- Verify every downloaded artifact against its signed SHA-256 digest and expected version/platform.
- Never embed the private signing key in source code, GitHub artifacts, or the installer.
- Reject downgrade or cross-channel updates unless an explicit supported recovery action is used.

## Data preservation
- Application files and user data must be stored separately.
- Back up the local IndexedDB workspace export and per-user GIS data files before any migration.
- Verify backup readability before applying a migration.
- Preserve drawings, .INP models, GeoPackages, rasters, vectors, attachments, and custom project files.
- A failed app update must not delete or reset user data.
- A failed database migration must restore the verified pre-migration backup or leave the original data untouched.
- Rollback must restore a compatible application/runtime set; never silently roll back data schema without a tested reverse migration.

## Release promotion
- CI builds a versioned Windows artifact from a specific Git commit.
- CI runs unit, integration, packaging, signature, and clean-install smoke tests.
- Preview publishes to a preview manifest only after CI passes.
- Stable publishing requires explicit release approval and promotes the exact tested artifact; it must not rebuild different bits during promotion.
- Production website and Supabase production configuration remain untouched unless separately approved.
- Keep release notes, commit SHA, artifact hashes, SBOM, and test evidence for every published version.

## Initial implementation rule
Do not enable the updater in production until signing, backup/restore, interrupted-download recovery, failed-install rollback, offline behavior, and clean Windows upgrade tests all pass.


## Current package path
The Windows workflow now targets one portable offline package containing:
- `rayanaqua-desktop.exe`
- The complete Windows conda-forge PyQGIS/QGIS runtime under `gis-runtime/`
- The Microsoft-signed WebView2 Evergreen Standalone Runtime installer
- `install.ps1`, `uninstall.ps1` and `backup-local-data.ps1`

The install script uses the current Windows user's `%LOCALAPPDATA%\\Programs\\RayanAqua` directory and does not touch the separate `%LOCALAPPDATA%\\RayanAqua` data folder. The uninstall script removes only application files and the desktop shortcut. The GIS data backup script copies the persistent GIS data folder to a user-selected location.

This is a portable offline ZIP package, not yet a signed MSI/NSIS installer. Native Ed25519 manifest verification and signed-payload generation are implemented, but the updater remains disabled until a release keypair is provisioned and its public key/key ID are embedded in a new build. Artifact hash verification, package identity checks and a manual previous-version rollback script are present. An automatic post-update startup watchdog now waits for the new desktop UI to acknowledge health and restores the previous application/runtime if startup is not acknowledged within two minutes; this flow has not yet been exercised on a clean Windows machine. Data-schema migrations, execution of the gated release-signing workflow, Windows Authenticode code signing and clean-machine upgrade verification remain outstanding. The GitHub Actions artifact is an internal build artifact, not a public stable release.


## Preview/production boundary
The current Windows workflow exposes only the preview channel and requires the isolated preview Supabase URL/publishable key as GitHub Actions secrets plus the existing stable preview API alias as a GitHub Actions variable. If those preview-only settings are missing, the workflow may still produce an internal compile-check artifact with online login/team invitations disabled; the preview publishing workflow rejects that artifact. It contains no hardcoded production Supabase credentials or production API fallback. A stable desktop build is deliberately not offered yet: it must wait until the production backend, migrations, RLS, invitation/auth redirects and API compatibility have been compared and explicitly approved. The reserved stable manifest is not used by current builds.

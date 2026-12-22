# Desktop release and update protocol

## Channels
- Development: internal builds from the desktop development branch.
- Preview: acceptance builds tied to an exact Git commit and immutable artifact hash.
- Stable: only an explicitly approved preview artifact.
- Emergency: signed, narrowly scoped reliability/security releases.

## Manifest contract
A release manifest must include product ID, channel, semantic version, minimum supported version, exact commit SHA, artifact URL, SHA-256, artifact size, release notes, publication timestamp, platform/architecture, data-schema compatibility and signing key ID. The update client rejects malformed manifests, downgrade attempts, wrong products/platforms, hash mismatches and unknown signing keys.

## Safe update sequence
1. Check the selected channel when online; never interrupt active editing.
2. Show version, release notes, artifact size and compatibility.
3. Download to a staging directory.
4. Verify publisher signature and manifest hash before installation.
5. Verify local project backups and data schema compatibility.
6. Close the application cleanly and install side-by-side or atomically.
7. Run startup and data integrity health checks.
8. Keep the previous application version and pre-migration backup until success is confirmed; roll back on failure.
9. Preserve user project files and local database outside the application install directory.

## Current implementation status
- The desktop checks a channel-specific JSON manifest when online and shows an in-app update notice when a newer Windows x64 package is available.
- The native updater downloads the GitHub release ZIP, enforces the declared size, streams SHA-256 verification, rejects unsafe ZIP paths, validates the expected executable/runtime/installer files, and launches the per-user installer.
- The installer waits for the running app to exit, stages the new application files, retains the previous application directory, preserves local project/GIS data, and relaunches the updated app.
- The build workflow embeds the app version and preview/stable channel in package metadata. The current manifest is deliberately marked `available: false`; no release has been published.
- The update package is currently checksum-verified over HTTPS but is not yet publisher-signed. A compromised release account or manifest source could replace both the package and checksum. Authenticode/Tauri updater signing remains a release-hardening requirement.
- Automatic schema migration and automatic health-check rollback are not yet connected. Keep the previous application folder and user-data backups until those controls are implemented and verified.

No release should be called stable until the update path, signing, migration, rollback and clean-machine tests pass.

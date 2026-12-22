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
The release plan and architecture contract exist. The signed updater, installer, manifest hosting, signing keys, background download UI, migration runner and rollback execution are not yet implemented. No release should be called stable until these controls and clean-machine tests pass.

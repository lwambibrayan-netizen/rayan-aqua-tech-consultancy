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
- The desktop checks a channel-specific signed JSON envelope when online. The envelope carries a base64 payload and Ed25519 signature; the native Rust process verifies it against the public key embedded at build time before the UI can display an update.
- The native updater verifies the same Ed25519 signature again, checks every download parameter against the signed payload, downloads the official GitHub release ZIP, enforces the declared size, streams SHA-256 verification, rejects unsafe ZIP paths, validates the expected executable/runtime/installer files, and launches the per-user installer.
- Release signing uses `desktop/release/sign-manifest.mjs`; the private key remains outside source control. The public key and key ID are injected at desktop build time from repository Actions variables. If those values are not configured, the app cannot verify manifests and updates remain disabled.
- The installer waits for the running app to exit, stages the new application files, retains the previous application directory, preserves local project/GIS data, and relaunches the updated app.
- The build workflow embeds the app version and preview/stable channel in package metadata. Preview 0.1.0 has been published as `rayanaqua-desktop-preview-v0.1.0`; its signed preview manifest is available on the desktop development branch and points to the exact published ZIP, SHA-256 digest, package size and build commit. The stable manifest remains a disabled placeholder; no stable update is available.
- The release ZIP is signed at the manifest level using Ed25519. The Windows executable/package does not yet have an Authenticode publisher signature; Windows SmartScreen may warn. Windows Authenticode code signing remains a separate release-hardening requirement.
- Automatic data-schema migration is not yet implemented. The two-minute startup watchdog is connected: the installer writes a pending marker, starts the watchdog before launching the new app, and the React shell clears the marker after mounting. If the marker remains, the watchdog stops the new app and local GIS worker, restores the previous application directory, and relaunches the previous version. This mechanism still requires clean-Windows failure-injection testing.

The preview updater can display a signed preview update notice, but the complete download/install/backup/migration/rollback path has not yet been exercised on a clean Windows machine. No release should be called stable until the update path, signing, migration, rollback and clean-machine tests pass.


## Windows runtime and rollback
The offline package includes the QGIS/Python runtime, any native DLLs emitted beside the Tauri executable, the Tauri resource directory when present, and Microsoft's x64 Evergreen Standalone WebView2 Runtime installer. The installer verifies Microsoft's Authenticode signature and runs WebView2 silently only when the runtime is not already installed. The shared WebView2 runtime is left installed when RayanAqua is uninstalled.

The update installer keeps the previous application directory as `%LOCALAPPDATA%\\Programs\\RayanAqua.previous`. The new app must acknowledge successful React startup through the native `mark_update_healthy` command within 120 seconds. A separate watchdog process monitors the marker and restores the previous application if startup never acknowledges. This rollback preserves user data because project and GIS data live outside the application installation folder. The manual `rollback.cmd` remains available for failures discovered after startup.

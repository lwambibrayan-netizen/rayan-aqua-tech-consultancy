# RayanAqua Windows Desktop — Architecture

## Status
A Windows x64 development preview ZIP (0.1.0) has been published from the isolated desktop branch. It is not yet a conventional MSI/EXE installer, a stable release, or an approved production release.

## Goals
- Deliver a Windows 10/11 desktop application built from the existing RayanAqua React/Vite workspace.
- Preserve the existing web application and production deployments.
- Run engineering workflows locally wherever the underlying engine supports it.
- Require internet for invitation acceptance, first account activation, release checks, and optional cloud sync; support offline work after activation.
- Provide in-app, signed updates with backup, health checks, and rollback.
- Keep user project data separate from application binaries and updateable runtime components.


## Product identity and desktop entry experience

- The Windows application is presented as **RayanAqua Tool**, an engineering software product, not as the RayanAqua Tech Consultancy marketing website.
- Its unauthenticated desktop screen explains the engineering modules, private project workspaces, offline-first operating model, and secure engineer access. It does not show consultancy service enquiries, business email, WhatsApp contact, or consultation booking calls to action.
- The existing consultancy landing page remains the web experience. The desktop shell selects the tool-focused welcome screen only when running inside Tauri; the shared authenticated engineering modules remain the same.
- Native product name and window title are **RayanAqua Tool**. The authenticated desktop sidebar also uses the Tool identity.
- Online account creation and invitation acceptance require a network connection. Existing activated accounts can enter offline mode only when a valid protected local identity/session is available; Google sign-in and cloud changes require connectivity.

## Initial technology direction
- Desktop shell: Tauri 2 (Rust host, WebView2 on Windows).
- UI: reuse the existing React/Vite application; do not fork or redesign its engineering modules as a first step.
- Existing EPANET: retain the existing client-side `epanet-js` engine initially and verify offline operation.
- Existing CAD: retain the existing OCCT WebAssembly engine initially and verify WebAssembly assets load from the packaged application.
- GIS: package a Windows QGIS/PyQGIS runtime and its native dependencies as a separately versioned local worker. Do not assume `pip install pyqgis` is a valid Windows deployment strategy. Verify QGIS licensing, runtime discovery, PROJ/GDAL data paths, plugins, and subprocess startup on a clean Windows machine.
- Local project metadata, engineering documents, saved GIS drafts and device-only large GIS drafts: one account-scoped IndexedDB record store in the desktop WebView2 profile, with explicit JSON backup/restore and a pending-change outbox. GIS draft keys and backup records must include the authenticated user ID; never key local GIS drafts by project ID alone. Spatial source datasets and PyQGIS processing outputs: ordinary files and GeoPackage-compatible data under the per-user RayanAqua data directory. Preserve original source files and version the local record format; a native SQLite migration is not part of the current foundation.
- Authentication and team membership: existing Supabase project, RLS, invitation flow and user identity. No service-role key in the desktop client.
- Local credential protection: Supabase session/refresh tokens and the separate offline identity snapshot are stored in Windows Credential Manager through native Tauri commands. The desktop auth-storage adapter does not persist Supabase tokens in WebView2 localStorage. Never store plaintext passwords or reusable Supabase service-role/signing secrets.
- Release distribution: signed Windows installer and signed update artifacts, with a release manifest hosted separately from application APIs.

## Offline account model
1. An invited user accepts the invitation and establishes their Supabase password while online.
2. The invitation callback opens the installed application through a registered deep link (or a short-lived one-time activation code if safer).
3. The application exchanges the one-time credential online, validates the account and team membership, and registers the device.
4. A protected local credential is stored using Windows-native secure storage.
5. Offline unlock uses a Windows Credential Manager-protected identity snapshot, with no time-based expiry by default after first successful online validation; it is not an offline reimplementation of Supabase password authentication.
6. The local permission snapshot is the last successfully cached project membership. Revocation and membership changes cannot reach a disconnected device and take effect when it reconnects. The UI must show the last successful online validation time.
7. Never place Supabase service-role keys, signing private keys, or invitation secrets in the installer.

## Data safety and updates
- Store user data outside the install directory, under a per-user application-data directory.
- Keep application binaries, GIS runtime, cache, and user projects in separate directories.
- Before schema migration or runtime replacement: close active work, create a verified backup, and record the current application/data schema versions.
- Verify backup integrity before migration.
- Use forward migrations with explicit compatibility metadata; never silently downgrade a project schema.
- Install updates side-by-side or through an atomic staged replacement. Do not overwrite a running executable.
- Verify publisher signature and artifact hash before installation.
- Run post-update startup and local-data checks. If verification fails, restore the previous application version and retain the pre-migration backup.
- Keep user confirmation for ordinary updates; security-critical update policy must be explicit and documented.
- Offline users continue using the installed version and are notified when they reconnect.

## Release channels
- Development: internal engineering builds.
- Preview: controlled acceptance builds, not production.
- Stable: user-approved releases.
- Emergency: signed security/reliability releases.
Promotion requires testing the exact artifact that will be published. Production web hosting and Supabase production schema are not changed by desktop preview builds.

## Windows packaging requirements
- Windows 10/11 x64 is the first target; ARM64 is not included until separately tested.
- Build on GitHub Actions Windows runners, not on a developer's local machine.
- Package WebView2 bootstrapper/runtime strategy, VC++ runtime requirements, QGIS runtime, native DLLs, PROJ/GDAL data, and required plugins explicitly.
- Produce a conventional Windows installer (MSI or EXE), checksums, software bill of materials, release notes, and signed update metadata. The current 0.1.0 delivery is a portable ZIP containing the executable, PyQGIS runtime, WebView2 installer and PowerShell install/backup/rollback scripts.
- Code signing certificate availability and cost must be decided before public distribution. Unsigned internal builds must be clearly marked and Windows SmartScreen warnings disclosed.
- Do not claim offline completeness until tested on a clean Windows VM with network disabled after activation.

## Non-goals for the first milestone
- No production promotion.
- No Railway downgrade, deletion, or migration.
- No replacement of Supabase authentication or existing RLS.
- No claim that all PyQGIS tools work offline until the packaged runtime passes Windows acceptance tests.
- No removal of the current web app.

## Milestones
1. Desktop shell compiles and opens the existing UI on Windows.
2. Existing CAD and EPANET modules work inside the packaged shell.
3. Local PyQGIS worker starts with all native dependencies and passes GIS smoke tests.
4. Secure invitation activation and offline account unlock.
5. Local project storage, backup/restore and migrations.
6. Signed in-app updater with preview/stable channels and rollback.
7. Build and verify a conventional Windows installer.
8. Clean-machine offline acceptance suite and user-approved release.


## Local engineering services now wired in the desktop branch
- The existing PyQGIS service in `app.py` is being made portable across Linux staging and Windows desktop. Windows paths use the packaged conda runtime; Linux keeps the existing staging paths.
- Tauri starts the PyQGIS service as a loopback-only child process, assigns a random per-process API key, and proxies permitted requests through native commands. The worker is not exposed on the LAN.
- GIS import, export and CRS transformation are routed to the local worker. Terrain status, grid, least-cost route, profile, comparison, contour, slope, analysis and saved-output listing/downloads are routed locally as well.
- Imported vector/raster source files are persisted under the user's local RayanAqua GIS data folder. Terrain analysis prefers a local GeoTIFF DEM; if no local DEM covers the analysis area, it asks for a local DEM rather than silently depending on a remote service.
- Previously fetched QGIS WFS feature responses are cached by account, project and layer for offline reuse. Live WMS/WFS refresh still requires a network connection.
- The GIS map switches to a coordinate-labelled engineering grid when the network is offline. It does not claim to provide offline satellite imagery or street tiles.
- The Windows build workflow creates a conda-forge QGIS runtime, runs a native import/health check, and packages the executable and runtime together. The portable package includes per-user install, uninstall and GIS-data backup scripts.

## Local data boundaries
- IndexedDB records and pending mutations are exported through the workspace JSON backup, with SHA-256 integrity checking.
- Device-only large GIS drafts use the same account-scoped IndexedDB store and are included in the workspace backup. When connectivity returns, drafts within the cloud limit are automatically uploaded in verified chunks; drafts exceeding the 50 MB per-draft cloud limit remain safely local and must be exported or split before cloud synchronization.
- Large GIS datasets and PyQGIS processing outputs live under `%LOCALAPPDATA%\\RayanAqua\\GIS\\processing`; use `backup-local-data.ps1` to copy these files. The application install/uninstall scripts do not delete this data directory.
- The Windows offline identity is a Windows Credential Manager-protected identity snapshot with no time-based expiry by default. It is not a cryptographically signed authorization grant; cached roles are rechecked by the server when queued mutations sync. Project document and GIS-draft edits carry expected versions; the API rejects stale writes with HTTP 409 and preserves the local edit in the outbox. When a retry receives 409 after a lost response, the client reads the authoritative server record and removes the queued mutation only if the remote data exactly matches the local payload; a different remote value remains a real conflict and is never silently overwritten. Account or team revocation cannot reach a disconnected device until it reconnects.


## Invitation activation portal
- A static Cloudflare Pages portal source now exists at `desktop/invitation-portal`. It verifies Supabase invitation token hashes, lets invitees set a password, and then presents the Windows download link.
- The portal build uses only public Supabase URL/publishable-key configuration. It never contains a service-role key. The short-lived invite access token is held in tab-scoped session storage and cleared after password activation.
- Cloudflare Pages deployment, its final public URL, the preview-only `INVITATION_PORTAL_URL` setting, Supabase preview redirect allowlisting, and the invitation email template change to `{{ .TokenHash }}` are still pending. The existing invite redirect is not changed until the portal is live.


### Windows conda-forge QGIS runtime layout
The Windows QGIS prefix is the conda environment's `Library` directory, with Python bindings under `Library/python` and plugins under `Library/python/plugins`. The runtime explicitly sets `QGIS_PREFIX_PATH`, `PYTHONPATH`, `GDAL_DATA`, `GDAL_DRIVER_PATH`, `GEOTIFF_CSV`, `PROJ_LIB/PROJ_DATA`, `QT_PLUGIN_PATH` and the DLL search path. Do not use `Library/apps/qgis` as the conda-forge prefix.


## Offline engineering maps
A shared coordinate-labelled Leaflet grid layer is used by AquaGIS and AquaIrrigation whenever the device reports no network connection. Imported project geometry remains visible over the grid. Satellite/street imagery is not represented as available offline; users can use locally imported GeoTIFF imagery or terrain rasters instead.


## WebView2 offline dependency
The Windows package includes Microsoft's x64 Evergreen Standalone WebView2 Runtime installer. The initial installer verifies Microsoft's Authenticode signature and runs the standalone installer silently only when no WebView2 runtime is detected. This avoids relying on an internet bootstrapper during first installation. The shared Evergreen runtime is not removed during RayanAqua uninstall because other Windows applications may use it.

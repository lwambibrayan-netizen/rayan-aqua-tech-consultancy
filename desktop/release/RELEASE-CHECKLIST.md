# Desktop preview release checklist

A preview release is a deliberate, manual operation. The workflow publishes only the exact successful Windows build selected by its run ID; it does not rebuild a different commit.

1. Update the version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` together.
2. Configure the isolated preview Supabase URL/publishable key, stable preview API alias, and Ed25519 public key/key ID in the documented GitHub Actions secrets/variables. Never use production credentials for preview builds.
3. Run the **RayanAqua Windows Desktop Build** workflow on `feature/windows-desktop-offline-foundation` with channel `preview`.
4. Confirm the exact run has passed TypeScript checks, application tests, PyQGIS runtime import, local GIS HTTP smoke test, Tauri build, WebView2 signature verification and offline package assembly. Record its run ID and commit SHA.
5. Trigger **Publish RayanAqua Desktop Preview** from the isolated development branch by adding/updating `desktop/release/publish-preview.json` with `buildRunId`, `version` and `releaseNotes` (see `publish-preview.schema.json`). If the workflow is available through the Actions UI, the equivalent manual inputs may be used. The workflow checks the run, package metadata, embedded public-key fingerprint, commit SHA, runtime contents and artifact digest; it signs the release payload, creates a GitHub prerelease from the exact ZIP, and updates the signed `latest-windows-x64.json` manifest on the development branch.
6. If the publishing workflow fails, do not manually set `available: true`. Resolve the reported issue and rerun it against a successful build. The stable manifest is not changed.
7. Set the GitHub Actions variable `RAYANAQUA_DESKTOP_PREVIEW_DOWNLOAD_URL` to the exact GitHub release asset URL, then run the Cloudflare invitation portal workflow. It deploys only after the preview Supabase/API and Cloudflare settings are configured.
8. Verify the signed manifest is publicly readable from its raw GitHub URL. Install a preview build on a clean Windows machine, reconnect to the internet, confirm the update notice appears only after native signature verification, and exercise update/rollback.
9. To stop a faulty preview, replace the preview manifest with the disabled placeholder or republish a signed manifest pointing to a previous known-good artifact. Never edit the stable manifest as part of preview recovery.

## Stable release gate

The current workflows publish preview releases only. A stable desktop release must not be created until production API/backend compatibility, Supabase Auth redirects, migrations, RLS, invitations, environment scopes, signing-key policy and the exact tested artifact have been compared and explicitly approved. The production website, production Supabase configuration and production desktop channel remain untouched.


A preview update must also demonstrate the 120-second startup-health acknowledgement and automatic rollback path, plus the manual rollback fallback, before its manifest is marked available.

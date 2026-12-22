# Desktop preview release checklist

This checklist describes a future release operation. It does not publish anything by itself.

1. Update the version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` together.
2. Run the Windows desktop workflow on `feature/windows-desktop-offline-foundation` with channel `preview`.
3. Confirm the exact run has passed TypeScript checks, application tests, PyQGIS runtime import, local GIS HTTP smoke test, Tauri build and package creation.
4. Download the `rayanaqua-windows-x64-offline-package` artifact from that exact successful run. It contains `RayanAqua-Windows-x64.zip`.
5. Publish a GitHub prerelease from the exact build commit and upload the ZIP as `RayanAqua-Windows-x64.zip`. Do not rebuild a different commit for the release.
6. Compute the ZIP's SHA-256 and byte size. Create a payload JSON with `available: true`, the version, preview channel, official GitHub release asset URL, checksum, size, publication time and exact commit SHA.
7. Sign the payload with `node desktop/release/sign-manifest.mjs payload.json signed-envelope.json`, using the private Ed25519 key held only in the protected release secret `RAYANAQUA_UPDATE_PRIVATE_KEY` and the configured `RAYANAQUA_UPDATE_KEY_ID`. Publish the resulting envelope as `latest-windows-x64.json`; never publish the unsigned payload as the update manifest.
8. Ensure the matching raw 32-byte Ed25519 public key (base64) and key ID are configured as GitHub Actions variables `RAYANAQUA_UPDATE_PUBLIC_KEY` and `RAYANAQUA_UPDATE_KEY_ID` before building desktop clients. The public key is embedded in the client; the private key must never enter the repository or installer.
9. Verify the signed manifest is publicly readable from the raw GitHub URL. Launch an installed preview desktop build, reconnect to the internet, confirm the update notice appears only after native signature verification, and run update/rollback checks on a clean Windows machine.
10. After release verification, leave the manifest pointing to the latest known-good preview package. To stop a faulty release, set `available: false` or point the manifest to the previous known-good package.

## Stable release gate

The current workflow only offers the preview channel. A stable desktop build must not be created until the production API/backend compatibility, Supabase Auth redirects, migrations, RLS, invitations and environment scopes have been compared and explicitly approved. The production website is not promoted by this release checklist.

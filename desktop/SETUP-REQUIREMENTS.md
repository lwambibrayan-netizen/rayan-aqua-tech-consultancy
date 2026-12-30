# One-time setup for a distributable Windows desktop preview

The desktop source and offline runtime can be built without these settings. A package built without preview backend settings is an internal compile-check only: online login, team invitations and cloud sync are disabled. The release workflow rejects it.

## GitHub Actions secrets

Configure these only with the isolated preview values:

- `RAYANAQUA_PREVIEW_SUPABASE_URL`: preview Supabase project URL.
- `RAYANAQUA_PREVIEW_SUPABASE_PUBLISHABLE_KEY`: matching preview publishable/anon key. Never use a service-role key in the desktop app.
- `CLOUDFLARE_API_TOKEN`: Cloudflare Pages deployment token.
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID.
- `RAYANAQUA_UPDATE_PRIVATE_KEY`: Ed25519 private key PEM used only by the protected preview-release signing workflow.

## GitHub Actions variables

- `RAYANAQUA_PREVIEW_API_BASE_URL`: the existing stable Vercel preview API alias. Do not use a one-off preview URL or production URL.
- `RAYANAQUA_UPDATE_PUBLIC_KEY`: raw 32-byte Ed25519 public key, base64 encoded.
- `RAYANAQUA_UPDATE_KEY_ID`: key identifier matching the private key.
- `RAYANAQUA_DESKTOP_PREVIEW_DOWNLOAD_URL`: exact GitHub Release ZIP asset URL after the first verified preview release.

## Preview-only service configuration

1. Build and publish the Cloudflare Pages project `rayanaqua-invitations` using the dedicated portal workflow.
2. Copy the resulting Pages URL into `INVITATION_PORTAL_URL` in the Vercel **Preview** environment only.
3. Add that exact Pages URL to the preview Supabase Auth redirect allowlist.
4. Verify the preview invitation email redirects to the Pages portal, the invite token is accepted, the member sets a password, and project membership becomes active.
5. Set `RAYANAQUA_DESKTOP_PREVIEW_DOWNLOAD_URL` to the exact public GitHub release asset URL and rerun the Cloudflare portal workflow.

## Release safety

- The Windows build may run as an internal compile-check without preview secrets, but the publishing workflow requires the preview backend to be configured and verifies that the selected package was built with the matching update-signing public key.
- The preview publishing workflow accepts only a successful build from `feature/windows-desktop-offline-foundation` and publishes the exact artifact from that run.
- Stable release, production Vercel settings, production Supabase Auth redirects, production database schema and production promotion remain separate and require explicit approval.
- No Railway service, paid hosting plan, or production environment is required for the Windows offline package distribution path.

# RayanAqua invitation portal (Cloudflare Pages)

## Cloudflare Pages settings
- Framework preset: None
- Root directory: `desktop/invitation-portal`
- Build command: `npm run build`
- Build output directory: `dist`

## Build environment variables
Set these in Cloudflare Pages for the preview environment:
- `SUPABASE_URL`: the isolated RayanAqua preview Supabase project URL
- `SUPABASE_PUBLISHABLE_KEY`: the preview project's public publishable key
- `DESKTOP_DOWNLOAD_URL`: the published Windows x64 offline ZIP release URL
- `API_BASE_URL`: the existing stable Vercel preview alias

The publishable key is intended for browser use. Never put a Supabase service-role key in this portal.

## Supabase invitation email template
The portal supports both:
- The default Supabase `{{ .ConfirmationURL }}` flow, which redirects to the portal with a verified invitation session in the URL fragment.
- A custom token-hash link:
```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite">Accept invitation</a>
```

The invitation API runs inside the Supabase Edge Function and reads `INVITATION_PORTAL_URL` from that function's own environment. Set it as a **Supabase Edge Function secret** on the isolated preview project (Dashboard → Edge Functions → Secrets, or the Supabase CLI); a Vercel environment variable is not forwarded into the Edge Function. Point it to the exact deployed Cloudflare Pages preview URL only after that site is live. If the secret is unset, the function falls back to the existing stable Vercel Preview alias, which also supports the password-setup route. Add the chosen exact URL to the preview Supabase Auth allowed redirect URLs. Do not change Production.

## Invitee flow
1. Invitee opens the one-time invitation link.
2. The portal verifies the Supabase invitation, supporting both the default confirmation redirect and the token-hash format.
3. Invitee sets a password. The portal holds the short-lived access token only in tab-scoped sessionStorage while the password form is open, then clears it after activation or when the tab closes. The password is never stored.
4. The portal calls the preview API to activate the exact invited project membership for the authenticated user.
5. The portal shows the Windows package download link.
6. Invitee installs RayanAqua and signs in with the same email and password.
7. The desktop app stores a Windows Credential Manager-protected offline identity after successful online validation.
This page only handles invitation activation and download guidance. It does not run engineering tools; those are bundled in the Windows desktop package.


## Automated preview deployment

The repository workflow `.github/workflows/cloudflare-invitation-portal.yml` builds the static site on changes to this folder. It uploads a reviewable build artifact on every run. It deploys only when all required preview settings are present.

Configure these GitHub repository Actions secrets:
- `CLOUDFLARE_API_TOKEN`: Cloudflare API token with permission to manage Pages projects/deployments for the target account.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID.
- `RAYANAQUA_PREVIEW_SUPABASE_URL`: the isolated preview Supabase URL.
- `RAYANAQUA_PREVIEW_SUPABASE_PUBLISHABLE_KEY`: the matching public publishable key.

Configure these GitHub Actions variables:
- `RAYANAQUA_DESKTOP_PREVIEW_DOWNLOAD_URL`: exact published preview ZIP asset URL. Leave unset until a verified desktop package is published; deployment will remain skipped.
- `RAYANAQUA_PREVIEW_API_BASE_URL`: the existing stable Vercel preview alias, not a one-off deployment URL.

The workflow creates/uses the separate Pages project `rayanaqua-invitations` and deploys its `preview` branch. It does not deploy or modify the RayanAqua production website, production Supabase project, or production invitation settings. After the Pages URL is known, configure `INVITATION_PORTAL_URL` only in Vercel Preview and add that exact URL to the preview Supabase Auth redirect allowlist. Production remains unchanged.


## Optional GitHub Actions deployment
A manual preview deployment workflow is available at `.github/workflows/deploy-invitation-portal.yml`.

1. Create a Cloudflare Pages project named `rayanaqua-invitations` in the Cloudflare dashboard. It can be a direct-upload project; Git integration is not required.
2. Add GitHub repository secrets:
   - `CLOUDFLARE_API_TOKEN` (Cloudflare Pages Edit permission)
   - `CLOUDFLARE_ACCOUNT_ID`
3. Add GitHub repository variables:
   - `RAYANAQUA_PREVIEW_SUPABASE_URL`
   - `RAYANAQUA_PREVIEW_SUPABASE_PUBLISHABLE_KEY`
   - `RAYANAQUA_PREVIEW_API_BASE_URL` (the existing stable Vercel preview alias)
   - `RAYANAQUA_DESKTOP_DOWNLOAD_URL` (set after the first approved Windows release)
4. Run the GitHub Actions workflow **Deploy RayanAqua invitation portal** manually. It publishes the `preview` branch deployment.
5. Use the exact Cloudflare Pages preview URL returned by the deployment for `INVITATION_PORTAL_URL` in the Vercel Preview environment and the preview Supabase Auth redirect allowlist.

Do not set these values in the Vercel Production environment. The workflow only deploys the portal preview; it does not deploy or modify the RayanAqua production web app.

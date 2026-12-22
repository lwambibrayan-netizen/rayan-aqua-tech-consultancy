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

The invitation API must set `redirectTo` to the deployed Cloudflare Pages URL. Set `INVITATION_PORTAL_URL` in the Vercel **Preview** environment to that URL, then add the URL to the preview Supabase Auth allowed redirect URLs. Do not change the Production environment. Do not enable this redirect until the Pages site is deployed.

## Invitee flow
1. Invitee opens the one-time invitation link.
2. The portal verifies the Supabase invitation, supporting both the default confirmation redirect and the token-hash format.
3. Invitee sets a password. The portal holds the short-lived access token only in tab-scoped sessionStorage while the password form is open, then clears it after activation or when the tab closes. The password is never stored.
4. The portal calls the preview API to activate the exact invited project membership for the authenticated user.
5. The portal shows the Windows package download link.
6. Invitee installs RayanAqua and signs in with the same email and password.
7. The desktop app stores a Windows Credential Manager-protected offline identity after successful online validation.
This page only handles invitation activation and download guidance. It does not run engineering tools; those are bundled in the Windows desktop package.

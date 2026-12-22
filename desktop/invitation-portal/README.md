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

The publishable key is intended for browser use. Never put a Supabase service-role key in this portal.

## Supabase invitation email template
Configure the invitation email link to send the invite token hash to the portal:
```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite">Accept invitation</a>
```
The invitation API must set `redirectTo` to the deployed Cloudflare Pages URL. Set `INVITATION_PORTAL_URL` in the Vercel **Preview** environment to that URL, then add the URL to the preview Supabase Auth allowed redirect URLs. Do not change the Production environment. Do not enable this redirect until the Pages site is deployed.

## Invitee flow
1. Invitee opens the one-time invitation link.
2. The portal verifies the invite token with Supabase Auth.
3. Invitee sets a password; the portal does not persist the access token or password.
4. The portal shows the Windows package download link.
5. Invitee installs RayanAqua and signs in with the same email and password.
6. The desktop app stores a Windows Credential Manager-protected offline identity after successful online validation.

This page only handles invitation activation and download guidance. It does not run engineering tools; those are bundled in the Windows desktop package.

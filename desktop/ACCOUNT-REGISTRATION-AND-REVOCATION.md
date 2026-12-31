# Website registration, desktop activation and offline revocation

## Product behavior

- Public customers register on the RayanAqua website before receiving the Windows installer.
- Registration collects full name and email; company and phone are optional. A password is required for account recovery and direct sign-in.
- Registration does not send an email-verification step. The UI must clearly tell users that the address is not proven to belong to them until they complete an ownership check; password recovery and account changes must still use secure recovery.
- After registration, the website issues a short-lived, single-use activation ticket. It must never put a password, Supabase refresh token, service-role key, or long-lived device credential in a download URL or installer.
- The customer downloads the generic Windows installer, installs it, then completes first activation using a custom URI/deep-link handoff from the website to the installed Tool. The app exchanges the ticket online and stores a per-device credential in Windows Credential Manager.
- Existing invitation email remains a separate route. An invitee accepts the owner-issued one-time invitation, installs the same generic installer, and activates only the project membership and role attached to that invitation.
- Subsequent launches open directly into the workspace. There is no mandatory local PIN prompt.

## Current Preview implementation status

Implemented on the feature branch and Preview Supabase only:
- The website calls a server-side public-registration function. It creates the Auth user with email confirmation already marked complete, validates profile/password fields, and applies per-IP and per-email hourly rate limits. The browser then signs in automatically with the newly created credentials.
- The registration page exposes the Windows download only after account creation and sign-in succeed.
- First desktop activation currently happens during the first desktop sign-in: the app requests a short-lived single-use ticket, registers a per-account device secret, and stores it in Windows Credential Manager.
- A Windows Task Scheduler logon task runs the separate device monitor. It checks the account service independently of the main Tool and repeats checks while online. Network/service failures do not create a revocation marker.
- The Tool checks the marker on startup, during periodic/network-reconnect validation, and before protected API/sync operations. Restored project access can reactivate a reversible membership-based revocation.
- Preview team-management functions revoke devices when a member loses all project access; deleting the final Auth account cascades device records. If account deletion fails, the device is explicitly revoked.

Still outstanding before acceptance:
- Website-to-installer custom URI/deep-link handoff is not yet implemented. A new customer currently signs in once inside the installed Tool to complete first activation.
- Invitation activation is server-authorized before device validation, but the same first desktop sign-in is still required; the invitation email does not yet carry an installer activation ticket.
- Windows Credential Manager and Task Scheduler code must pass the new Windows CI tests and be exercised on an actual Windows installation.
- Full browser E2E and the final Windows CI run must pass before merging into the stable Preview branch.

## Device revocation contract

- Every activated Windows installation has a unique device ID and a random, high-entropy device secret. The server stores only a cryptographic hash of the secret.
- A lightweight Windows per-user background agent starts at Windows sign-in, remains independent of the main RayanAqua UI, and checks the Preview/Production account service when connectivity becomes available. It also performs periodic checks while online.
- The agent sends only its device ID and device secret over HTTPS. It does not need the user's password or Supabase refresh token.
- The server evaluates the account and all project memberships. A disabled membership denies access to that project; a member with no remaining active project access is denied entry to the Tool. A deleted member's device credentials are revoked. Owners retain owner access.
- On a confirmed revocation, the agent writes a protected revocation marker to Windows Credential Manager. The next Tool launch checks that marker before restoring the offline identity and blocks workspace entry.
- The main application also checks revocation on startup and whenever connectivity returns, so a running Tool cannot continue syncing or performing privileged actions after the server denies access.
- If the computer is powered off, signed out, disconnected, or the agent is stopped, revocation cannot arrive until the next successful connection. No design may claim instant remote revocation while a device is offline.
- Revocation never deletes local project files. Users retain their local engineering data for recovery/export; server sync and protected workspace access are denied.

## Security requirements

- Separate Preview and Production Supabase endpoints, keys, device records, deep-link callbacks and release channels. Fail closed on missing or mismatched channel configuration.
- No service-role key or device-signing secret in the website bundle, desktop installer, or local logs.
- Use short-lived, single-use activation tickets with server-side hashing, expiry, and atomic consumption.
- Bind device records to the authenticated Supabase user and the invitation/project context where applicable.
- Device secrets are generated with a cryptographically secure random source, stored in Windows Credential Manager, and never logged.
- Public registration must have server-side validation, abuse/rate controls, duplicate-account handling, and generic error responses that do not reveal whether an email exists.
- Enforce owner/editor/viewer permissions on the server with existing RLS and project-team checks. Client-side role state is never authoritative.
- Revoke device records on account deletion and on final project membership removal. Do not globally revoke a user who still has another active project or owns a project.
- Keep existing local project data, updater notifications, backup/rollback behavior, and engineering workspaces unchanged.

## Website experience

1. RayanAqua Tool download page explains Windows support, offline work after activation, and the one-time online activation step.
2. Register form: full name, email, password, optional company and phone.
3. Successful registration leads to the Windows download and a clear post-install activation action.
4. Invitation links continue to the private invitation acceptance route and do not expose public registration.
5. The existing website visual baseline and consultancy pages remain unchanged outside the Tool download/registration flow.

## Acceptance tests

- New customer registers without an email-verification email, signs in, downloads the generic installer, and activates the correct account on first launch.
- A second device can be registered without reusing the first device's secret.
- Invitation activation applies the correct project and View/Edit role.
- Disabled member is blocked from the disabled project; if no other active project membership remains, the next connected agent check records a Tool-level revocation.
- Deleted member's account and device credentials are revoked without deleting local project files.
- Reconnect while the main Tool is closed: background agent receives revocation; next launch is blocked.
- Reconnect while Tool is open: account state refreshes and protected cloud actions are denied.
- Offline authorized user can reopen and continue local engineering work.
- Agent failure or unreachable service does not falsely mark an account revoked; the device stays in its last authorized offline state until it can reach the service.
- Verify Preview only, including packaged Windows installer and actual Windows background-agent startup. Production remains untouched until explicit approval.

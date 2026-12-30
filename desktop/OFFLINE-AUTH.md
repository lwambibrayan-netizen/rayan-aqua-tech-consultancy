# Offline account activation and access contract

## Security invariants
- Users accept invitations and set their password online through the existing Supabase Auth flow.
- Passwords and Supabase refresh tokens are never copied into the desktop's offline identity record. The Supabase session itself is stored separately in Windows Credential Manager through the desktop auth-storage adapter; the desktop does not persist auth tokens in WebView2 localStorage.
- After a successful online user validation, the Windows desktop stores a minimal identity snapshot in Windows Credential Manager (Windows user-scoped protected storage).
- The snapshot contains the Supabase user UUID, display details, a generated device identifier, the last online validation time and an optional offline expiry (`null` means no time-based expiry).
- Offline access has no time-based expiry by default, matching the offline-first requirement. A future policy may add a configurable expiry only with explicit product approval.
- Local project permissions come from the last successfully cached project list. The server remains authoritative: every synchronised mutation is checked again against current membership and role policies.
- Team invitations, membership changes, account deletion and other privileged cloud actions require a live connection.
- No service-role key, invitation secret or password is included in the installer.

## Offline session behavior
1. User accepts an invitation or signs in online and establishes their account.
2. Supabase validates the account; the desktop stores a minimal device-local identity snapshot in Windows Credential Manager.
3. Project lists, project documents and GIS drafts are cached in the local workspace, scoped by Supabase user UUID.
4. On a network failure, the desktop may restore the cached identity indefinitely and use locally cached project roles for local work. A disconnected device cannot receive account revocation or permission changes until it reconnects.
5. Offline changes are written locally and queued in order.
6. When a live Supabase session returns, queued changes are replayed in order. The server rechecks project access; rejected changes remain queued for recovery/export.
7. If the offline window expires, the user must reconnect and authenticate again.

## Important limitation
This is a Windows-user-protected offline identity cache, not a server-signed offline authorization token. A Windows account administrator or compromised local user profile is inside the local trust boundary. Membership revocation cannot be enforced while the device is disconnected; it takes effect when the user reconnects. A future device-registration and asymmetric signed-grant mechanism can strengthen this model.

## Implementation status
- Windows Credential Manager save/read/delete commands are implemented.
- Online Supabase user validation refreshes the device-local identity record.
- Desktop startup can restore the identity during a network failure, subject to the no time-based expiry by default.
- Local project/document/GIS-draft cache and ordered offline mutation queue are implemented.
- Server-side idempotent project and GIS-draft creation supports safe replay after a lost response.
- Device registration, server-side revocation, and cryptographically signed grants remain future hardening work.


## Local Windows PIN workspace unlock

- After a user has completed the existing online account activation or invitation flow, the desktop requires them to create a local workspace PIN before entering the engineering dashboard.
- The PIN is stored only in the current Windows user's Credential Manager vault. It is not written to Supabase, project records, WebView2 local storage, or application configuration.
- On later launches, the cached protected offline identity is restored and the user unlocks the workspace with the local PIN. Normal workspace opening does not require entering a Supabase password.
- The native Tauri command refuses to overwrite an existing PIN. PIN verification is performed locally; cloud authorization and RLS checks remain mandatory for every cloud mutation and synchronization.
- A PIN does not create an account, accept an invitation, grant project access, or bypass server-side role checks. First activation and invitations still require an internet connection.
- The PIN currently protects access within the Windows user profile; it is not full-disk encryption and cannot protect against a compromised Windows administrator account. Windows account security remains part of the trust boundary.
- Forgotten-PIN recovery and a native retry lockout policy must be implemented and tested before stable release. Do not expose the PIN-reset command in the normal UI.

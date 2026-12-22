# Offline account activation and access contract

## Security invariants
- Passwords are never stored by the desktop application.
- Supabase access and refresh tokens are not treated as permanent offline credentials.
- The Windows Credential Manager stores only an opaque, server-issued offline grant.
- The grant is signed by a server-held private key. The corresponding public verification key is embedded in the application.
- The desktop verifies signature, issuer, audience, subject, device binding, issue time, expiry and offline grace before allowing offline access.
- A grant is scoped to one user, one registered device and a permission snapshot. Team membership changes and revocation are enforced at the next successful online validation.
- No service-role key, signing private key, invitation token or reusable password is included in the installer.

## Grant payload contract
Required signed claims:
- `iss`: RayanAqua identity issuer.
- `aud`: `rayanaqua-desktop`.
- `sub`: Supabase user UUID.
- `device_id`: registered desktop device UUID.
- `team_memberships`: project/team IDs and server-authorized roles, derived from trusted server-side membership records, never from user-editable `user_metadata`.
- `iat` and `online_validated_at`: issuance and last online validation timestamps.
- `offline_until`: server-selected end of offline grace.
- `jti`: unique grant ID for revocation/audit.
- `schema_version`: permission payload version.

The production issuer must use a dedicated asymmetric signing key stored only as a server secret. The desktop must reject unknown signing key IDs, malformed claims, expired grants, a mismatched device ID, or unsupported schema versions.

## Activation sequence
1. User accepts the email invitation online and sets their Supabase password.
2. Desktop completes Supabase authentication and registers the device.
3. A server endpoint validates the user's current project/team memberships using trusted database records and issues the signed grant.
4. Desktop verifies the grant before storing it in Windows Credential Manager.
5. Offline startup retrieves the grant from Credential Manager and verifies it natively before loading the account's local workspace.
6. On reconnect, desktop refreshes membership and grant state. Revoked or expired grants block offline access after the configured grace period.

## Implementation status
- Native Windows Credential Manager save/read/delete commands are present.
- The signed grant issuer, asymmetric signature verifier, device registration, revocation endpoint and offline sign-in UI are not yet connected.
- Offline authentication must remain disabled until those parts are implemented and security-tested. Do not replace this with a locally cached user profile or a plaintext password.

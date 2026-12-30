# Desktop update signing key management

RayanAqua uses Ed25519 signatures for update manifests. The desktop binary contains only the raw 32-byte public key. The private key is used only by the release operator and must never be committed, uploaded as a build artifact, or included in the installer.

## Create the first keypair

Generate the key on a trusted machine and store the private key in an encrypted password manager or protected offline backup:

```bash
openssl genpkey -algorithm ED25519 -out rayanaqua-update-private.pem
openssl pkey -in rayanaqua-update-private.pem -pubout -out rayanaqua-update-public.pem
openssl pkey -pubin -in rayanaqua-update-public.pem -outform DER | tail -c 32 | base64 -w 0
```

The final command prints the raw public key as base64. Do not paste or upload the private key into chat, source control, or the installer.

## Configure GitHub

Repository Actions variables:
- `RAYANAQUA_UPDATE_PUBLIC_KEY`: the raw 32-byte public key printed above, base64 encoded.
- `RAYANAQUA_UPDATE_KEY_ID`: a stable identifier such as `rayanaqua-ed25519-2026-01`.

Repository Actions secret:
- `RAYANAQUA_UPDATE_PRIVATE_KEY`: the complete PEM private key. Use only in a protected release-signing workflow or a trusted release operator's local environment.

Every desktop binary must be built after the public key and key ID variables are configured. The native Rust verifier embeds the public key at compile time. A desktop binary built without a valid key cannot verify manifests and therefore cannot install updates.

## Sign a release payload

Prepare a JSON payload containing the release fields documented in `release-payload.schema.json` (inside the signed payload). Set `available: true` only after the exact ZIP has been published and its byte size and SHA-256 have been computed.

Then run:

```bash
RAYANAQUA_UPDATE_KEY_ID=rayanaqua-ed25519-2026-01 \
RAYANAQUA_UPDATE_PRIVATE_KEY="$(cat rayanaqua-update-private.pem)" \
node desktop/release/sign-manifest.mjs payload.json signed-envelope.json
```

Publish the generated envelope to the channel manifest path. The desktop checks the key ID and asks the native Rust verifier to validate the Ed25519 signature before displaying an update. The native installer verifies the same signature again and checks that all download parameters match the signed payload.

## Rotation and compromise

- Never replace a public key in an already released binary and assume older binaries will trust it.
- Key rotation requires a planned transition with a release signed by the old key that introduces a new trusted key, or an explicit new installer distribution.
- If the private key is suspected compromised, set the channel manifest to the disabled placeholder immediately, stop publishing updates with that key, and distribute a new installer after key rotation.
- Keep stable and preview release keys/channels separated operationally. Do not use the stable channel until the user explicitly approves a production release.

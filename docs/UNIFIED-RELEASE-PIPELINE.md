# RayanAqua unified release pipeline

The designated release entry point is `.github/workflows/unified-release.yml` on
`feature/windows-desktop-offline-foundation`.

## Release flow

1. CI runs type checks, unit tests, independent EPANET reference checks, database
   migration integration, browser acceptance, and the production frontend build.
2. The reusable Windows stage builds and validates the offline Windows package
   and MSI for the Preview channel.
3. The reusable desktop publisher verifies the exact caller commit and build
   artifact, signs the updater manifest, and publishes the Preview release.
4. The unified workflow verifies the matching READY Vercel Preview deployment
   and attaches or confirms the single stable Preview alias.

The Windows build and desktop publisher are reusable workflow components only;
they are not independent release entry points. The production channel is not
exposed through manual Windows workflow dispatch.

## Production safety

Production promotion remains disabled until the Production readiness gates are
implemented and pass: exact commit/artifact identity, Vercel deployment
configuration, Supabase migration/schema/function compatibility, auth and
environment parity, installer signing, and post-promotion health checks. The
workflow must not alter Production aliases or databases while those gates are
unmet.

## Alias-only repair

The `preview_alias_only` dispatch path checks the already-tested commit's
READY non-Production Vercel deployment and confirms that the stable alias is
attached. It does not rebuild the app or change Production.

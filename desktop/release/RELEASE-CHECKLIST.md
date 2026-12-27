# RayanAqua desktop unified release checklist

## One release entry point

The only release entry point is `.github/workflows/unified-release-pipeline.yml`.
- `windows-desktop.yml` is a reusable build/test workflow only.
- `publish-desktop-release.yml` is a reusable publisher for both Preview and Production.
- No direct Windows-build dispatch, manual release-request JSON, or separate workflow-run publisher is used.
- Preview builds run automatically when the permanent stable Preview branch receives an application change.
- Production is available only through the unified workflow's `promote_to_production` input after Preview succeeds and all gates pass.

## Before a new desktop release

1. Increment `version` in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` together. Release tags are immutable; never reuse an existing version tag.
2. Confirm the stable Preview branch contains the exact source intended for testing.
3. Confirm Preview Supabase URL/publishable key, stable Preview API alias, update-signing public key/key ID, and update-signing private-key secret are configured.
4. Confirm the Preview database read-only URL and Production database read-only URL are configured before requesting Production promotion.
5. Production Authenticode certificate and password must be configured before Production build; unsigned Production MSI publication is blocked.
6. Configure required reviewers on the GitHub `production` environment. The workflow references this environment as a gate; repository administrators must verify its protection rules.

## Automatic Preview sequence

1. The unified pipeline records the immutable source commit.
2. The reusable Windows workflow builds the Preview MSI and complete offline ZIP with Preview backend configuration.
3. It runs TypeScript, Rust, application, PyQGIS, GIS, MSI installation, project-data preservation, backup, rollback and uninstall checks.
4. The unified publisher downloads the exact artifacts from the same workflow run, verifies commit/channel/backend metadata and the Ed25519 update key, chunks the offline ZIP, signs the update manifest, creates an immutable versioned Preview release, updates `latest-windows-x64.json`, and refreshes the stable Preview MSI download pointer.
5. If any stage fails, the signed Preview manifest is not advanced.

## Production promotion sequence

1. Start the unified workflow manually from the stable Preview branch with `promote_to_production=true`.
2. The pipeline compares Preview and Production migration coverage, columns, RLS state/policies, PostgreSQL event triggers, function definitions/owners/security flags/ACLs, table triggers and application-role grants. Only the explicitly documented legacy-column nullability compatibility and reviewed formatting-only function hashes are allowed.
3. The `production` environment approval gate must pass.
4. The Production MSI is built from the exact same source commit with Production Supabase/API configuration. This is currently a separate channel-configured build, not byte-identical promotion of the Preview MSI.
5. Production Authenticode signing is mandatory and independently verified.
6. The unified publisher verifies the exact Production artifacts, creates the immutable Production release, updates `latest-windows-x64-stable.json`, and refreshes the Production MSI download pointer.
7. The signed Production updater manifest is committed to the permanent stable Preview branch because installed Production clients fetch it from that branch's raw GitHub URL. Production website code and its URL are untouched; the Production latest-MSI release asset is refreshed only after the gates pass.

## Data-safety requirements

- Never copy Preview user data into Production or replace Production tables with Preview data.
- No schema migration may drop columns, tables, functions, triggers, policies, or grants without a reviewed backup and explicit data-preservation plan.
- Existing client project files, cloud documents, GIS drafts, local offline records, and team memberships must survive application updates.
- The installer must keep user data outside the application install directory and retain rollback capability until startup health is confirmed.
- Offline clients continue using their installed version; the signed update manifest is checked when they reconnect.
- If the release publisher fails after creating a versioned tag, do not overwrite that tag. Diagnose the failure and use a new version only when a new artifact is built and verified.

## Current limitations

- Preview and Production MSI builds currently use different compile-time backend configuration. Same-MSI promotion requires a separate runtime-configuration design and acceptance tests; do not claim byte-identical promotion until that is implemented.
- Supabase Auth Site URL, redirect allowlists, SMTP/email templates and invitation settings require independent verification in the Supabase Auth configuration. Database parity alone does not prove Auth parity.
- The repository integration cannot currently verify GitHub environment required-reviewer settings. Confirm them in repository Settings before enabling Production promotion.
- Windows Authenticode signing is mandatory for Production; Preview may be unsigned and must be clearly labelled as such.

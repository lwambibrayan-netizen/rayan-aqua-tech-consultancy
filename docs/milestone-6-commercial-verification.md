# Milestone 6 — Commercial verification

This milestone follows the six-stage roadmap image saved in the Library. Its scope is exactly: **automated tests, independent CAD file compatibility, performance, recovery, mobile usability, security and engineering validation.**

## Verification rules

- A green CI run proves only the checks actually executed on that commit. It is not desktop CAD certification, production deployment, or a security penetration test.
- No production deployment or promotion is permitted as part of this milestone without the user's separate approval.
- Never claim native DWG support. DXF is the supported exchange path; external desktop application open/save/visual review must be recorded separately.
- Engineering outputs must retain units, CRS/datum, source provenance, assumptions and warnings. Unverified terrain/catalogue data must never be presented as surveyed or manufacturer-certified.
- Each acceptance item must link to a reproducible test, fixture, or recorded external verification.

## Acceptance gates

1. **Automated verification:** typecheck, full unit/regression suite, production build, bundle budget, browser E2E and PyQGIS service smoke tests pass on one commit.
2. **Independent CAD compatibility:** independent DXF fixtures are imported/exported and audited; a real desktop CAD application open/save/visual round-trip is recorded before claiming full desktop compatibility.
3. **Performance:** initial JS bundle stays within 900 KiB raw / 300 KiB gzip; specialist 3D/GIS modules remain lazy-loaded; representative workspace load/interaction timings and large-drawing behavior are measured.
4. **Recovery:** project drawing, engineering network, GIS drafts, catalogue data and 3D solids survive save, reload and reopen; failed/partial saves are visible and do not silently overwrite newer data.
5. **Mobile usability:** at 390×844 and a narrow 360 px viewport, users can navigate projects and access core AquaCAD controls without page-level horizontal overflow; touch/pan and readable controls are checked.
6. **Security:** unauthenticated requests are rejected; authenticated project/document/GIS-draft access is owner-scoped; cross-engineer read/write/delete attempts are denied; RLS is enabled for every project-owned table; no service-role credential is shipped to the browser; terrain service credentials stay server-side.
7. **Engineering validation:** independent EPANET/WNTR comparisons, units/CRS/datum handling, missing-elevation behavior, hydraulic warnings, topology/clash checks and BOQ reconciliation are verified with known fixtures and provenance.

## Baseline evidence entering Milestone 6

- Commit `b2ae650522b6441630be7132de16799b7afa0072`, workflow run `46479890802`: typecheck/tests/build job and browser/PyQGIS job both succeeded.
- Unit/regression suite: 43 test files, 290 tests passed.
- Independent DXF parser tests: ezdxf R2010 external fixture import and R2000 export audit passed. This is parser-level evidence, not a visual desktop CAD round-trip.
- Independent hydraulic comparison: WNTR / EPANET 2.2 reference comparison passed; Net3 168-hour EPANET simulation passed.
- Browser workflow: 7 tests passed, including CAD save/reopen, PyQGIS health/self-test, GIS-to-CAD workflow, clash review and AquaCAD P&ID/profile/isometric/pipe-catalogue workflow.
- Bundle budget is enforced by `scripts/check-bundle-budget.mjs` at 900 KiB raw / 300 KiB gzip.
- Supabase schema enables RLS on projects, project_documents and gis_drafts, with `auth.uid()` ownership predicates. API validates bearer tokens and queries through the caller's JWT.
- New mobile browser acceptance test was added on commit `0c21fcc0cfdd4992ec69d94291a00aa6ebbf8a65`; its result is pending CI.

## Known limitations / carry-forward items

- **M5 full acceptance is not yet signed off:** the green run verifies representative engineering workflows, but the current automated suite does not include a dedicated BOQ-to-saved-network reconciliation test or a complete save/reopen assertion covering network + terrain references + catalogues + P&ID + profiles + BOQ together. These must be closed before commercial engineering sign-off.
- Real AutoCAD/QCAD/LibreCAD visual open-save round-trip remains external and unverified.
- A real two-engineer Supabase integration test must attempt cross-tenant reads/writes/deletes against a deployed test project; static RLS contract checks are not a substitute.
- The newly added mobile acceptance test initially timed out at the default 45-second Playwright limit while loading the full workspace; seven other browser tests passed. The test now allows 180 seconds to distinguish slow startup from a functional failure. A fresh CI run is still required to validate this correction, then touch interaction should be manually reviewed on an Android device.
- Production deployment, real project data migration/recovery, backup restore and production security testing remain unverified until performed in an approved non-production environment.

## Current status

**IN PROGRESS.** Baseline commit `b2ae650` CI is green. The first mobile run on `0c21fcc` completed with 7 browser tests passing and the new mobile test timing out at 45 seconds; no mobile layout assertion result was reached. The test timeout was raised to 180 seconds in `e10dcb0`, but this change has not yet been validated by a new workflow run. Remaining gates above are open until backed by evidence; no commercial certification or deployment is claimed.

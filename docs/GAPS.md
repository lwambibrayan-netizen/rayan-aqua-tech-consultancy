# AquaCAD implementation gaps — staged CAD delivery

This file tracks implementation against Rayan_aquaCAD_COMPLETE_Spec_V1-V2-V3.md. V3 is authoritative. Statuses describe code evidence on this feature branch, not certification.

| Spec area | Status | Evidence / remaining work |
|---|---|---|
| §2.1 layered architecture | PARTIAL | Geometry predicates and editing utilities are UI-independent TypeScript modules. A complete kernel/document/command/application boundary is not yet enforced across the application. |
| §2.2 kernel technology and licensing | PARTIAL | Integrated pinned occt-wasm 5.18.6 / Open CASCADE as a lazy worker-backed WASM B-rep kernel. Wrapper MIT OR Apache-2.0 and compiled WASM LGPL-2.1-only notices are included; WASM URL is replaceable with VITE_OCCT_WASM_URL. Final commercial legal review and deployed asset replacement test remain. |
| §2.3 validation, Result boundary, units, determinism | PARTIAL | AquaCAD project coordinates are metres; the OCCT adapter converts metres to the kernel's millimetres and converts bounds, area, volume, tessellation positions and deflections back. STEP is exported in mm; STL is explicitly treated as unitless mm. Safe edit and polygon-boolean result boundaries exist. Many legacy public functions still throw, and a unified typed Result API is not yet adopted. |
| §2.4 global tolerances | PARTIAL | Shared absolute + relative metre tolerances, angular radians tolerance, normalized parametric tolerance and exact IEEE-754 orientation/in-circle predicates exist. New curve/surface checks consume the angular policy; legacy hard-coded epsilons remain. |
| §3.1 math library | PARTIAL | 2D point, distance, bounds, transforms, segment predicates and viewport math exist. New 3D vectors, quaternion rotation, column-major Matrix4 operations/inversion, AABB bounds and OBB separating-axis intersection are covered by unit tests. Exact IEEE-754 orientation and in-circle predicates are implemented and tested. Bracketed bisection and Householder QR least-squares solvers are also implemented and covered by tests. |
| §3.2 curves | PARTIAL | Analytic line, circle and circular-arc primitives expose parameter evaluation, tangent, curvature, length, closest point, split, trim, reverse and bounds. The OpenCascade worker exposes conic/B-spline/NURBS curve queries and editing operations; AquaCAD's direct authoring and editing UI for these curve families is not yet integrated. |
| §3.3 surfaces | PARTIAL | Analytic plane, cylinder, cone, sphere and ring-torus point/normal/curvature/closest-point operations exist. The OpenCascade kernel supplies analytic and spline B-rep surfaces and surface queries. AquaCAD still needs direct surface construction, trim/offset/blend operations and complete surface-intersection workflows. |
| §3.4 topology / B-rep | PARTIAL | Added an explicit topology incidence graph and validation, plus integrated OpenCascade B-rep shape handles, validity checks, bounds, measures and subshape counts in a worker. Full edge/face editing, loop orientation workflows, healing, persistent topology naming and broad STEP fixture compatibility remain. |
| §3.5 boolean and modeling | PARTIAL | Planar union/subtract/intersect/split/section are implemented and fuzz-tested. The OpenCascade worker exposes real solid fuse/cut/common/split/section, extrusion, revolution, repair and STEP import/export. Fillet/chamfer/shell/offset/loft/sweep and more robust 3D tangent/coincident regression fixtures still need project-level UI and golden tests. |
| §3.6 meshing / tessellation | PARTIAL | Analytic surface grid tessellation, mesh validation/repair and STL/OBJ export are implemented. OpenCascade BRepMesh tessellation is integrated into the 3D workbench with linear and angular deflection controls. Decimation, LOD, robust mesh healing and 3MF export remain. |

## Current branch additions

- cad-precision.ts / cad-math.ts: shared precision, exact orientation/in-circle predicates, 3D vectors, quaternions, matrices, AABB/OBB and numerical solvers.
- cad-curves.ts / cad-surfaces.ts / cad-topology.ts: analytic curve/surface primitives and a validated B-rep incidence graph.
- cad-boolean.ts / cad-editing.ts: planar booleans/split/section, atomic edit wrappers, self-intersection and zero-area validation, conservative repair.
- cad-mesh.ts: analytic surface tessellation, mesh validation/cleanup and STL/OBJ export.
- occt-kernel.ts / OcctKernelWorkbench.tsx: lazy OpenCascade worker, metre↔millimetre adapter, solid primitives/booleans, STEP/STL/B-rep I/O, tessellation and project-persisted STEP solids.
- THIRD_PARTY_NOTICES.md and licenses/: OpenCascade wrapper/WASM licensing and replacement requirements.
- Regression and browser tests added under tests/ and e2e/.


## Milestone 2 — 2D drafting, layers, snapping and DXF

**Status: IN PROGRESS.** This milestone follows Volume 3 precedence and covers the Volume 1 §4.1/§4.3/§11.2 requirements, Volume 2 drafting platform requirements, and Volume 3 §3 production gaps (2D-1 through 2D-6).

| Area | Current evidence | Remaining exit work |
|---|---|---|
| Drawing primitives and editing | Existing 2D canvas supports line, polyline, rectangle, circle, ellipse and arc construction; modify operations include move/copy/rotate/mirror/scale/stretch, trim/extend, fillet/chamfer, offset and arrays. Added select-similar by visible entity type and layer. | Complete command parity, reliable edit previews, robust curve/ellipse workflows and regression coverage for each mode. |
| View navigation | Wheel zoom and pointer-drag pan logic exist in the canvas; viewport transform helpers are unit-tested. Added browser coverage that asserts drag-pan changes the saved SVG viewBox. | Verify browser result, touch gestures, pointer-capture cancellation, fit-to-drawing and viewport persistence. |
| Object snaps | Endpoint/midpoint/center/quadrant/nearest/intersection plus perpendicular/tangent construction candidates exist. Added deterministic priority selection and configurable running snap modes in the canvas. | Verify browser settings test; add arc/ellipse intersection and tangent cases, snap cycling and a broad geometry/aperture E2E suite. |
| Layers and standards | Layer templates exist for water utility, civil site and mechanical drawings; layer validation and plot lineweight checks exist. | Add full drawing-standard presets, layer naming translation, layer states/filters and round-trip persistence tests. |
| Dimensions and annotation | Linear/aligned/angular/radial/diameter/ordinate/baseline/chain annotation primitives and associative references exist. | Verify grip editing, reassociation, dimension style persistence and DXF round-trip across annotation variants. |
| DXF exchange | DXF import/export modules and compatibility tests exist. | Prove independent external CAD compatibility, complete entity/style mapping and explicit conversion reports. |
| 2D production quality | Engineering block library, drawing audit, paper-space and revision helpers exist. Added isometric grid snapping, active-axis constraints, selectable left/top/right isoplanes and F5 cycling with unit tests. | Complete template library, remaining symbol/port coverage, iso text/dimension/arc-circle behaviour and pre-issue checker acceptance tests. |

### Milestone 2 changes started
- Added DEFAULT_SNAP_PRIORITY and chooseSnapCandidate to the shared geometry module. The helper validates candidate distances and tie tolerance, selects the nearest candidate, and resolves near-equal candidates deterministically by snap priority.
- Connected the CAD canvas snap resolver to the shared priority helper and added user-selectable running snap modes.
- Added same-type and same-layer selection commands for visible drawing entities.
- Added browser assertions for isoplane controls, snap-mode controls and drag-pan viewport movement; latest browser workflow is still running.
- Added unit coverage for nearest-candidate selection, tie-breaking and invalid inputs.
- Added isometric grid projection, active-plane axis constraint and LEFT/TOP/RIGHT plane cycling; connected the mode to the canvas and added F5 cycling plus browser coverage. CI verification is pending for the latest commits.

**Milestone 2 is not complete until** the drawing, snapping, layer/style, DXF round-trip and browser interaction acceptance checks pass. No preview or production deployment is authorized before all milestones are complete.

## Milestone 1 completion record

**Milestone 1 — Geometry and precision: COMPLETE** on feature branch commit `595770dbcfde655b01e1a33429388ff7b5dda821`.

Verified exit criteria:
- TypeScript typecheck passed.
- 233 unit tests passed across 32 test files, including precision predicates, closed-polyline validity, atomic edits, planar boolean fuzzing, topology, mesh and OpenCascade adapter coverage.
- Independent WNTR / EPANET 2.2 comparison passed.
- Production bundle build and initial-JavaScript budget check passed.
- Browser E2E: 4/4 tests passed. The CAD workflow created a 2 m B-rep box and cylinder, ran a solid cut, checked the 8 m³ result, exported STEP, re-imported STEP, saved the model in the project, reloaded the project and restored the saved solid as a valid B-rep.
- OpenCascade runs in a lazy WebAssembly worker. Project coordinates remain metres; kernel-boundary conversions to/from millimetres are covered by tests. LGPL notices and a replaceable WASM URL are included.

This closes Milestone 1 only. The remaining drafting, interoperability, parametric modelling, engineering-pack and final commercial-verification milestones remain open. It is not a claim of commercial certification. No preview has been opened or presented, no PR has been merged, and Production remains untouched. Preview remains deferred until every milestone is complete.
# AquaCAD implementation gaps — Phase 1 kernel foundation

This file tracks implementation against Rayan_aquaCAD_COMPLETE_Spec_V1-V2-V3.md. V3 is authoritative. Statuses describe code evidence on this feature branch, not certification.

| Spec area | Status | Evidence / remaining work |
|---|---|---|
| §2.1 layered architecture | PARTIAL | Geometry predicates and editing utilities are UI-independent TypeScript modules. A complete kernel/document/command/application boundary is not yet enforced across the application. |
| §2.2 kernel technology and licensing | PARTIAL | Integrated pinned occt-wasm 5.18.6 / Open CASCADE as a lazy worker-backed WASM B-rep kernel. Wrapper MIT OR Apache-2.0 and compiled WASM LGPL-2.1-only notices are included; WASM URL is replaceable with VITE_OCCT_WASM_URL. Final commercial legal review and deployed asset replacement test remain. |
| §2.3 validation, Result boundary, units, determinism | PARTIAL | CAD coordinates are documented as metres; unit conversion exists; safe edit and polygon-boolean result boundaries exist. Many legacy public functions still throw, and a unified typed Result API is not yet adopted. |
| §2.4 global tolerances | PARTIAL | Shared absolute + relative metre tolerances, angular radians tolerance, normalized parametric tolerance and exact IEEE-754 orientation/in-circle predicates exist. New curve/surface checks consume the angular policy; legacy hard-coded epsilons remain. |
| §3.1 math library | PARTIAL | 2D point, distance, bounds, transforms, segment predicates and viewport math exist. New 3D vectors, quaternion rotation, column-major Matrix4 operations/inversion, AABB bounds and OBB separating-axis intersection are covered by unit tests. Exact IEEE-754 orientation and in-circle predicates are implemented and tested. Bracketed bisection and Householder QR least-squares solvers are also implemented and covered by tests. |
| §3.2 curves | PARTIAL | Analytic line, circle and circular-arc primitives now expose parameter evaluation, tangent, curvature, length, closest point, split, trim, reverse, bounds and planarity/closure checks. Existing bulged-polyline arc operations remain. Ellipse, conic, Bézier, B-spline, NURBS, helix and composite curve implementations are missing. |
| §3.3 surfaces | PARTIAL | Analytic plane, cylinder, cone, sphere and ring-torus point/normal/curvature/closest-point operations exist. The OpenCascade kernel supplies analytic and spline B-rep surfaces. AquaCAD still needs direct surface construction, trim/offset/blend operations and complete surface-intersection workflows. |
| §3.4 topology / B-rep | PARTIAL | Added an explicit topology incidence graph and validation, plus integrated OpenCascade B-rep shape handles, validity checks, bounds, measures and subshape counts in a worker. Full edge/face editing, loop orientation workflows, healing, persistent topology naming and broad STEP fixture compatibility remain. |
| §3.5 boolean and modeling | PARTIAL | Planar union/subtract/intersect/split/section are implemented and fuzz-tested. The OpenCascade worker now exposes real solid fuse/cut/common operations and STEP import/export. More robust 3D tangent/coincident regression fixtures, fillet/chamfer/shell/offset/loft/sweep workflows and error-recovery coverage remain. |
| §3.6 meshing / tessellation | PARTIAL | Analytic surface grid tessellation, mesh validation/repair and STL/OBJ export are implemented. OpenCascade BRepMesh tessellation is integrated into the 3D workbench with linear and angular deflection controls. Decimation, LOD, robust mesh healing and 3MF export remain. |

## Current branch additions

- cad-precision.ts: shared precision policy, segment intersection classification, self-intersection detection, exact orientation sign.
- cad-boolean.ts: planar polygon union, subtraction and intersection; preserves holes and disconnected regions; pure operation and safe result wrapper.
- cad-editing.ts: self-intersection and zero-area closed-polyline validation, atomic edit wrapper, conservative duplicate-vertex repair that refuses curved polylines rather than altering their topology.
- Regression tests added under tests/.

## Exit gate

Phase 1 is NOT complete until the OpenCascade browser worker, solid boolean operations, STEP round-trip, persistent project restore and B-rep tessellation pass browser E2E tests; validity and boolean fuzz/golden tests pass; and the full CI/typecheck/build suite is green. A Vercel preview build alone is not proof of kernel correctness. Production remains out of scope for this branch.
# AquaCAD implementation gaps — Phase 1 kernel foundation

This file tracks implementation against Rayan_aquaCAD_COMPLETE_Spec_V1-V2-V3.md. V3 is authoritative. Statuses describe code evidence on this feature branch, not certification.

| Spec area | Status | Evidence / remaining work |
|---|---|---|
| §2.1 layered architecture | PARTIAL | Geometry predicates and editing utilities are UI-independent TypeScript modules. A complete kernel/document/command/application boundary is not yet enforced across the application. |
| §2.2 kernel technology and licensing | MISSING | No selected native/WASM B-rep kernel. Evaluate Open CASCADE or alternatives, verify exact distribution obligations and compatibility before adding dependencies. |
| §2.3 validation, Result boundary, units, determinism | PARTIAL | CAD coordinates are documented as metres; unit conversion exists; safe edit and polygon-boolean result boundaries exist. Many legacy public functions still throw, and a unified typed Result API is not yet adopted. |
| §2.4 global tolerances | PARTIAL | Shared absolute + relative metre tolerances, angular radians tolerance, normalized parametric tolerance and exact IEEE-754 orientation/in-circle predicates exist. New curve/surface checks consume the angular policy; legacy hard-coded epsilons remain. |
| §3.1 math library | PARTIAL | 2D point, distance, bounds, transforms, segment predicates and viewport math exist. New 3D vectors, quaternion rotation, column-major Matrix4 operations/inversion, AABB bounds and OBB separating-axis intersection are covered by unit tests. Exact IEEE-754 orientation and in-circle predicates are implemented and tested. Bracketed bisection and Householder QR least-squares solvers are also implemented and covered by tests. |
| §3.2 curves | PARTIAL | Analytic line, circle and circular-arc primitives now expose parameter evaluation, tangent, curvature, length, closest point, split, trim, reverse, bounds and planarity/closure checks. Existing bulged-polyline arc operations remain. Ellipse, conic, Bézier, B-spline, NURBS, helix and composite curve implementations are missing. |
| §3.3 surfaces | PARTIAL | Analytic plane, cylinder, cone, sphere and ring-torus point/normal/curvature/closest-point operations exist with validation and tests. Elliptical, spline, ruled, extrusion/revolution, offset and blend surfaces plus surface intersections and trimming are missing. |
| §3.4 topology / B-rep | PARTIAL | Added a topology incidence graph for vertices, edges, faces, shells, solids and compounds; adjacency queries, reciprocal-reference checks, connected-shell checks, edge manifoldness and optional Euler characteristic checks are tested. Geometric B-rep curve/surface attachment, face-loop orientation, true geometric healing and production kernel integration remain missing. |
| §3.5 boolean and modeling | PARTIAL | Linear planar polygon union/subtract/intersect and infinite-line split are implemented through the existing Turf dependency and return GeoJSON with holes/disconnected regions. Deterministic rectangle boolean fuzz tests are added. Planar section extraction now returns separate line spans around holes. This is not a B-rep solid boolean kernel; robust 3D tangent/coincident cases remain missing. |
| §3.6 meshing / tessellation | PARTIAL | Analytic surfaces can be tessellated to triangle grids; mesh bounds, normals, index/degeneracy/manifold checks, conservative face cleanup and ASCII STL/OBJ export are implemented and tested. Chordal/angular-error adaptive meshing, B-rep meshing, robust orientation/repair, decimation, LOD and 3MF export remain missing. |

## Current branch additions

- cad-precision.ts: shared precision policy, segment intersection classification, self-intersection detection, exact orientation sign.
- cad-boolean.ts: planar polygon union, subtraction and intersection; preserves holes and disconnected regions; pure operation and safe result wrapper.
- cad-editing.ts: self-intersection and zero-area closed-polyline validation, atomic edit wrapper, conservative duplicate-vertex repair that refuses curved polylines rather than altering their topology.
- Regression tests added under tests/.

## Exit gate

Phase 1 is NOT complete until the mandatory §2–§3 gaps above are implemented or deliberately resolved through an approved kernel integration, validity and boolean fuzz/golden tests pass, and the full CI/typecheck/build suite is green. A Vercel preview build alone is not proof of kernel correctness. Production remains out of scope for this branch.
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



## Uploaded AquaCAD shell + Volume 4 interaction specification (2026-11-30)

The uploaded `Rayan_aquaCAD_Volume4_Tool_Interaction_Spec.md` is now version-controlled as `docs/SPEC4.md`; the uploaded `Rayan aquaCAD — Workspace Shell.html` is preserved verbatim at `docs/reference/aquacad-workspace-shell-reference.html`. Both are retained as project references; the HTML is not used as a replacement CAD runtime. Its canvas stores screen-pixel coordinates, its drawing state is in-memory only, and its handler table wires only a small subset of the listed tools; most commands explicitly run as stubs. Replacing the project React CAD workspace with this file would discard the current metre-based engineering model, project persistence, GIS/EPANET links, OpenCascade worker and existing drafting workflows.

**Integration added on this branch:**
- `cad-tool-registry.ts` adds searchable command definitions using the uploaded shell's command IDs/aliases and groups, but lists only actions that route to existing real workspace controls or handlers. `cad-command-input.ts` now parses absolute `x,y`, relative `@dx,dy`, relative distance-angle `@distance<angle`, and explicit mm/cm/m/km/in/ft coordinates when a verified drawing calibration exists.
- `Cad3DEnginePanel.tsx` now routes command names and aliases into actual drawing, selection, undo/redo, pan/zoom, snap toggles, annotation, water-network placement, EPANET, export, clash and audit actions. Modify commands (MOVE/COPY/ROTATE/MIRROR/SCALE/STRETCH/TRIM/EXTEND/FILLET/CHAMFER/OFFSET/ARRAY) open the existing Modify controls with an explicit instruction to select, configure and preview; they are not falsely presented as independent command-prompt implementations.
- Command search suggestions are keyboard/screen-reader labelled and responsive; the existing React SVG drawing, project-scoped save model and engineering modules remain authoritative.
- `tests/cad-tool-registry.test.ts` tests ID/alias uniqueness, alias resolution and engineering-keyword search; `tests/cad-command-input.test.ts` covers coordinate formats, calibration-based units and invalid input. Browser acceptance exercises command search → LINE drawing, typed absolute/relative-polar coordinates, PAN activation and MOVE routing to the existing Modify controls.

**Volume 4 compliance remains PARTIAL.** The upload defines detailed prompt state machines, dynamic input, preview, transactions, cancellation, error codes, selection filters, undo parity and per-tool acceptance tests. The new registry is a navigation/command-routing layer, not proof that all 1,000+ listed interactions have been implemented. Still required: full prompt-driven selection and snap-override resolution, direct-distance input, dynamic input fields, shared transaction/undo service, per-tool preview/cancel/invalid-input coverage, remaining command implementations and explicit G1–G10 acceptance. Do not claim the whole Volume 4 tool catalogue is wired or commercially complete until those gates pass.

## Milestone 2 — 2D drafting, layers, snapping and DXF

**Status: IN PROGRESS.** This milestone is being implemented as the 2D drafting core and the Volume 3 §3 production gaps (2D-1 through 2D-6) are being tracked explicitly. Code presence is not equivalent to standards certification or external CAD interoperability certification.

| Area | Current evidence | Remaining exit work |
|---|---|---|
| Drawing primitives and editing | Existing canvas supports line, polyline, rectangle, circle, ellipse and arc construction; modify operations include move/copy/rotate/mirror/scale/stretch, trim/extend, fillet/chamfer, offset and arrays. Added select-similar by visible entity type and layer. | Complete command parity, reliable previews, robust curve/ellipse workflows and acceptance tests for each command. |
| View navigation | Wheel zoom, pointer-drag pan, fit-to-extents and viewport transforms exist. Browser coverage asserts drag-pan changes the SVG viewBox. | Confirm browser result on the latest branch; add touch-gesture and pointer-capture cancellation coverage. |
| Object snaps | Endpoint/midpoint/center/quadrant/nearest/intersection/perpendicular/tangent candidates, deterministic priority, configurable running snap modes, Tab cycling, exact circular-arc snaps and arc-line/arc-circle intersections are implemented. | Exact ellipse and arc-arc intersection/tangent snaps; touch/aperture coverage and broader tangent/perpendicular golden cases. |
| Layers and styles | Filter, add, safe rename, empty-layer delete, show/hide/isolate, lock, plot, color, linetype and lineweight controls exist. Seven authored ISO/BS/ANSI/ASME/DIN/GB/JIS drafting profiles now apply dimension styles, lineweight conventions, display units and missing annotation layers. | Layer naming-scheme translation (ISO 13567/AIA-NCS/BS 1192/custom), richer layer states/filters, and saved/reopened style round-trip acceptance. The authored profiles are not a claim of formal standards compliance. |
| Sheet templates and index | A0–A4, ANSI A–E and Architectural A–E sheet dimensions; water site-plan, pipeline detail, water isometric, civil site-plan and mechanical detail templates; drawing index, searchable sheet list, automatic sheet numbering and SHEET X OF Y title-block field. | Revision table, border zone references, fuller title-block field templates and index search across the complete project set. |
| Scale assistant | Standard-scale best-fit calculation accounts for model extents, printable margins and title-block area; unit tests cover fit/no-fit and invalid inputs. | Add end-to-end workflow coverage and custom-scale recommendation. |
| Water engineering symbols | Added original valve, strainer, hydrant, flanged-joint, flexible-coupling, pipe-support, thrust-block and instrument symbols with named ports and default tag/spec/size properties. The insertion panel now exposes editable per-symbol attributes; ball/butterfly/globe valves and hydrants create linked water-network components. | Remaining reducer/tee/plug/needle, pump variants and complete dynamic attribute editing/connection behaviour. Library definitions are not a substitute for licensed manufacturer dimensions. |
| Isometric drafting | Isometric grid snap, active-axis constraints, LEFT/TOP/RIGHT isoplanes, F5 cycling, plane-oriented text and dimension text rotation are implemented and unit-tested. Zoom extents now includes visible water-network and annotation geometry. | True isocircle/ellipse entities, iso hatch, isoplane-aware pipe glyphs, weld/flow/break/continuation symbols and plotted iso-dimension extension geometry. |
| Dimensions and annotation | Linear/aligned/angular/radial/diameter/ordinate/baseline/chain annotations and associative anchor resolution exist; iso text rotation is retained in screen drawing and DXF. | Grip-edit/reassociation coverage, complete dimension-style round-trip and iso plotted-label verification. |
| Pre-issue audit and revisions | Added checks for missing title-block fields, low text height, unassociated dimensions, duplicate geometry, invalid sheet scales and empty/out-of-viewport viewports. Revision history and status fields exist. | Revision clouds/triangles/transmittal, overlapping-dimension checks, unresolved xref and open-hatch checks, and full pre-issue acceptance fixtures. |
| DXF exchange | ASCII DXF import/export and unit/layer/style mapping tests exist. Browser test now imports a small independent ASCII DXF fixture and exports a DXF download. | Run the latest browser test; verify files in independent external CAD applications and expand entity/style conversion reports. DWG remains outside this milestone without a licensed SDK. |

### Milestone 2 implementation evidence
- Shared snap-priority helper and configurable running object snap modes are wired into the canvas.
- Layer manager includes filter, safe rename/delete, show-all/hide-all/isolate and same-type/same-layer selection.
- Standards Manager has seven authored profiles with before/after summary, line conventions, units and dimension style application.
- Sheet-size catalogue and five shipped engineering templates are integrated; sheet index and numbering are exposed in the drafting workspace.
- Added best-fit plot-scale assistant and unit tests.
- Expanded the original water symbol library and added port/default-property regression coverage.
- Isometric drafting now supports grid/axis snapping, F5 isoplane cycling and rotated text/dimension labels.
- Pre-issue audit has expanded issue codes and regression coverage.
- Browser coverage is being extended for snap modes, isoplanes, layer operations/locks, standards, sheet templates/index, editable block attributes, external DXF import/export/re-import and pan. Latest end-to-end results are still pending.

**Milestone 2 exit gate:** typecheck, unit tests, production build, all drafting browser tests and DXF import/export acceptance must pass on the same latest commit. Independent external CAD verification and the explicitly listed Volume 3 production gaps remain tracked separately. No preview or production deployment is authorized before all milestones are complete.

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
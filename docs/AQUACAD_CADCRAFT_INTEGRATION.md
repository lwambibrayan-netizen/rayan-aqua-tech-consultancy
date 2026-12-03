# AquaCAD 2D interface + Open CASCADE integration

Status: staged OCCT 2D geometry adapter; not yet connected to the live viewport. Preview-only feature branch; production untouched.

## User-facing interface to preserve

Keep the current AquaCAD V3 / CADCraft-style workspace as the application shell. Do not replace it with OCCT's own UI (OCCT does not provide a complete drafting UI).

Preserve the V3 ribbon, workspace tabs, command prompt and history, grid and axes, pan/zoom, object snaps, selection, layers and properties, dimensions, annotations, engineering units, undo/redo, drawing tabs, save/open and project-scoped document management. The current branch already contains these shell and drafting systems; reuse them rather than copying a second competing shell.

## Target architecture

1. AquaCAD V3 shell owns the interface, command workflow, project identity and document persistence.
2. Drafting/document services own entities, IDs, layers, dimensions, annotations, history, units and DXF exchange.
3. OCCT 2D geometry adapter constructs exact analytic OCCT edges/compounds and supplies edge samples to the viewport. OCCT is the geometry authority for supported operations; the shell remains the interaction layer.
4. OCCT 3D workbench continues to own 3D B-rep solids and STEP exchange.
5. Water engineering adapters retain stable node/link IDs, pipe specifications, elevations, topology, GIS and EPANET semantics.

## Implemented in this branch

- occt-2d-drafting.ts adds an OCCT worker adapter for analytic line edges, circle edges, rectangles and straight-segment polylines.
- Project coordinates are metres; OCCT coordinates are millimetres. Conversion is explicit at the adapter boundary.
- The adapter returns edge paths sampled from OCCT geometry for the existing viewport renderer.
- Geometry handles have explicit release ownership.
- Zero-length geometry and bulged polylines are rejected rather than silently approximated.
- tests/occt-2d-drafting.test.ts covers unit conversion, circle/line/rectangle construction, invalid geometry and cleanup.

## Not yet implemented / not to be claimed

- The new adapter is not yet connected to the live 2D command dispatcher or viewport.
- Arc/bulge, ellipse, spline, hatch, text and dimension geometry are not yet routed through OCCT.
- OCCT does not provide AquaCAD's grid, snaps, command prompts, layers, dimensions UI, selection UI or document manager; these remain AquaCAD responsibilities.
- The OCCT adapter is not yet proven in a real browser build or against production project drawings.
- No 13-test browser acceptance suite or independent DXF round-trip is claimed as passed.

## Next implementation slices

1. Connect the adapter to the existing 2D document/command pipeline without replacing the V3 shell.
2. Add exact OCCT arc, ellipse and polyline-arc construction; preserve entity IDs, layers and annotations in the AquaCAD document.
3. Route trim/extend/offset/intersection and geometry queries to OCCT where supported; keep command-level undo/redo in the document transaction layer.
4. Render OCCT edge paths in the existing model-space viewport and verify coordinate transforms, zoom/pan and snapping alignment.
5. Add project save/reopen and DXF import/export round-trip tests.
6. Run the complete browser acceptance suite and test the same sample drawing in an independent AutoCAD-compatible CAD application.

## Deployment and production gate

- Work only on feature/cadcraft-engine-poc and the existing permanent preview alias.
- Do not intentionally trigger preview deployments during diagnosis or intermediate source work.
- Production remains untouched.
- Do not claim the migration is complete or promote anything until the 13 browser acceptance tests, real drawing round-trip, typecheck and production build have actually passed and the user approves.

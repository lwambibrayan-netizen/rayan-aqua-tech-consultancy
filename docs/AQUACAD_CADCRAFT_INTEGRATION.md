# AquaCAD CADCraft Integration POC

Status: isolated proof-of-concept branch; no production changes.

## Non-negotiable product boundary

- Keep the existing AquaCAD V3 shell as the application shell and user-facing workspace.
- Do not replace V3 navigation, project context, ribbon/tool layout, status strip, or workspace identity with CADCraft's standalone application chrome.
- CADCraft is evaluated as the 2D drafting engine behind the V3 viewport.
- OpenCascade remains responsible for 3D solids; AquaCAD remains responsible for water-network semantics and GIS/EPANET integration.

## Verified upstream integration surfaces

Reviewed upstream `storytold/cadcraft` source on 2026-12-03:

- `apps/cadcraft-web` is an eframe/WebAssembly browser application, built with Trunk.
- `apps/cadcraft-web/src/host.rs` implements same-origin iframe hosting using `?host=parent`.
- Host protocol events include `cadcraft:ready`, `cadcraft:open`, `cadcraft:save`, `cadcraft:dirty`, and `cadcraft:failed`. Drawings are exchanged as bytes, so the AquaCAD host can persist the engine's saved DXF/DWG bytes into the current project.
- `apps/cadcraft-web/src/api.rs` installs `window.cadcraft`, exposing the browser page control API.
- Upstream `docs/control-protocol.md` documents command execution, command catalog, drawing inspection, UI inspection, UI layout controls, pointer/key input, rendering, and document byte export.
- `crates/engine` is a separate Rust engine crate (`cadcraft-engine`); `crates/ui-egui` is its egui frontend. The frontend describes itself as a thin shell over the engine session. There is not currently a published TypeScript/React engine SDK in the inspected repository.

## Proposed integration shape

1. Build and serve the pinned CADCraft WebAssembly app under AquaCAD's own same-origin static path (for example `/cadcraft/`). Pin an upstream commit; do not track an unpinned moving main branch in production.
2. Mount that app in the V3 shell's central drawing viewport. The V3 shell itself remains the parent and remains visible.
3. Use the documented same-origin host bridge to open the active AquaCAD project's DXF into CADCraft and to persist `cadcraft:save` bytes back to that same project.
4. Use `window.cadcraft` for commands, command discovery, drawing inspection, and UI configuration. Map V3 ribbon actions to CADCraft command IDs. Configure CADCraft's own redundant toolbars/palettes to avoid duplicate controls where the upstream UI settings support it; retain only the drawing interaction surface needed inside the viewport.
5. Keep a project-scoped document owner check and explicit save/error handling. Never silently overwrite another project's drawing.
6. Translate/synchronize water-network domain objects through an explicit adapter. Do not treat arbitrary CAD entities as EPANET network objects; preserve stable AquaCAD IDs and engineering properties.
7. Keep the existing KJDraw path available behind a feature flag until the CADCraft POC passes acceptance.

## Known upstream risks to gate

The upstream README identifies the project as early development. Its gap register, updated 2026-12-01, identifies at least:
- No browser autosave/recovery.
- No real-file DXF/DWG corpus and no committed verification that files open cleanly in AutoCAD.
- Some geometry operations involving ellipse/spline tessellation have accuracy limitations.
- Some advanced block and xref capabilities remain incomplete or unavailable in the web build.

These are acceptance risks, not reasons to claim the engine cannot be used. AquaCAD must add its own autosave/project persistence and must test exported drawings against independent CAD applications.

## Acceptance gate before any production promotion

- V3 shell layout and ribbon remain visible and usable; no duplicate CAD chrome or nested scrolling.
- Canvas remains visible at desktop and mobile viewport sizes; pan, zoom, cursor and drawing coordinates align.
- LINE, PLINE, CIRCLE (center then radius), RECTANG (dimensions and two-point), ARC, OFFSET, TRIM, EXTEND, FILLET, CHAMFER, MOVE, COPY, ROTATE, MIRROR, rectangular array and polar array work through the V3 ribbon/command controls.
- Endpoint, midpoint, center, quadrant and intersection snaps work; grid and polar tracking behave predictably.
- Layers and Properties can be opened, closed, and reopened repeatedly without disappearing or covering the canvas.
- Save/reopen round-trip persists geometry, dimensions, layer properties, units, and water-network metadata to the correct project.
- DXF import/export is tested with independent AutoCAD-compatible software; unsupported entities are reported rather than silently discarded.
- GIS/EPANET synchronization preserves node/link IDs, pipe sizes, elevations, lengths, and engineering attributes.
- Browser acceptance suite, unit tests, typecheck, production build, and mobile viewport checks pass.
- No change is promoted to production until the user explicitly approves the verified preview.

## Current implementation stage

This branch records the verified integration contract and acceptance gate. The next implementation slice is the same-origin CADCraft web artifact/build pipeline and host bridge. The workflow installs a prebuilt Trunk binary and publishes the pinned static build only to this preview branch. Do not mount a remote/unpinned CADCraft website, do not replace V3 with the standalone CADCraft UI, and do not claim the POC is integrated until the browser build is actually present and tested.

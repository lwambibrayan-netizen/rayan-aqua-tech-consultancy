# Milestone 5 — AquaCAD engineering pack

This milestone follows the user's six-stage roadmap screenshot saved in the Library as Screenshot_20261129-202301.png.

## Roadmap position
1. Milestone 1 — Geometry and precision.
2. Milestone 2 — Complete 2D drafting.
3. Milestone 3 — Interoperability.
4. Milestone 4 — 3D parametric engine.
5. **Milestone 5 — AquaCAD engineering pack.**
6. Milestone 6 — Commercial verification.

The roadmap numbering is authoritative. Earlier conversation tracking used inconsistent labels for some completed work (including STEP persistence, DXF interoperability and water calculators). Those implementations remain useful, but their former labels do not redefine this roadmap.

## Required engineering-pack scope
- Intelligent pipework and water-network component placement.
- Engineering catalogues for pipes, fittings, valves, pumps, tanks and related components, with explicit material, dimensional and pressure-rating data.
- Pipe routing with connectivity, bends, tees, reducers and fitting schedules.
- Terrain-aware design: elevation data, ground profiles, pipe longitudinal profiles, cover/depth and slope calculations.
- Hydraulic design and EPANET integration, including a real network model, simulation results, pressure/velocity/headloss checks and clear warnings.
- P&ID authoring and water-system schematic design, including symbols, tags, line classes and consistency checks.
- Plan/profile/isometric drawing outputs linked to the same project model.
- Clash/interference checking for pipework and other modeled assets.
- Quantity take-off and BOQ derived from actual network geometry and component/catalogue data.
- Water-engineering interoperability, including EPANET INP and relevant GIS/CAD exchange formats such as IFC/LandXML where supported.

## Engineering and data-integrity requirements
- Keep geometry, project documents, pipe-network topology, hydraulic calculations, terrain and reporting in separate modules with typed interfaces.
- Use explicit unit conversion and coordinate-reference metadata. Never silently mix CAD drawing units, metres, millimetres and hydraulic units.
- Every placed network component must have stable identity, connectivity, editable engineering properties and project-scoped persistence.
- Changes to network geometry or component properties must invalidate dependent hydraulic/profile/BOQ results and require recalculation.
- Do not use illustrative pipe schedules or guessed elevations as authoritative design inputs. Label sample data and require real project data for design issue.
- Hydraulic outputs must be tested against independent reference calculations/engines and expose assumptions, boundary conditions and warnings.
- Terrain/profile outputs must distinguish surveyed/authoritative elevation from placeholder or interpolated data.

## Acceptance gates
1. Component/catalogue tests cover dimensions, materials, pressure classes, ports and invalid selections.
2. Routing tests cover valid connectivity, bends, tees, reducers, disconnected ends and topology errors.
3. Hydraulic tests compare representative cases with an independent EPANET/WNTR reference and verify pressure, flow, velocity and headloss.
4. Terrain/profile tests verify elevation sampling, chainage, slope, cover and missing-data handling against known fixtures.
5. P&ID and plan/profile/isometric browser tests verify symbols, tags, linked network IDs and output consistency.
6. Clash tests verify true geometric intersections/clearances, with tolerance and units explicitly controlled.
7. BOQ tests reconcile component counts and pipe lengths to the saved network, including fittings and catalogue selection.
8. Save/reopen tests prove that the complete network, terrain references, catalogues, P&ID, profiles and BOQ remain linked within the active project.
9. Typecheck, unit tests, production build, browser E2E and PyQGIS smoke tests pass on the same commit.

## Out of scope for this milestone
Standalone report-editor polish, generic title-block styling and general drawing print workflows are not the defining deliverable for Milestone 5. They may be retained as supporting capabilities or verified under the relevant 2D drafting/commercial-verification work, but must not substitute for the AquaCAD engineering pack.

## Current status
This document corrects a previous scope/numbering mismatch. It does not claim that the engineering pack is complete. Each required module must be audited against the current repository and implemented with evidence before this milestone can pass.

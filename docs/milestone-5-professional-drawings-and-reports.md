# Milestone 5 — Professional engineering drawings and reports

## Scope

Milestone 5 hardens the drawing-issue and project-document workflow for engineering deliverables:

- Professional dimensions and annotations, levels and labels, water symbols, layer/drafting standards, title blocks, drawing numbers, revisions and drawing indexes.
- Sheet templates, model-to-paper scale, paper-space layouts and viewport clipping.
- Single-sheet and complete multi-sheet PDF printing with paper dimensions, title blocks, revision information, legends, north arrow and graphic scale.
- DXF exchange with geometry, layers, linetypes, lineweights, units and annotation graphics retained to the documented interoperability contract.
- Project-specific engineering reports assembled from saved hydraulic, GIS, BOQ, calculation and drawing records; engineer notes must save against the active project.
- Save/reopen coverage for drawing sheets, annotation settings, revisions and report notes.

## Existing implementation carried into this milestone

AquaCAD already contains sheet templates and indexes, ISO/ASME and other authored drafting profiles, dimensions and leaders, title blocks, revision history, SVG sheet plotting, multi-sheet PDF print preparation, project reports and R2000 DXF export. Existing DXF limitations remain explicit: native DWG is not supported; dimensions export as graphics rather than associative native DIMENSION objects; block inserts are expanded rather than retained as editable block definitions; unsupported entities may be approximated or skipped with warnings.

## Milestone 5 acceptance added in this change

- Browser acceptance opens an isolated project, creates a second drawing sheet, invokes the complete drawing-set print workflow, and verifies two separate SVG sheet pages, both drawing numbers and per-page physical-size print rules in the print document.
- Browser acceptance opens the active project's report, verifies the project-specific report, saves engineer notes, confirms the saved-report state, and verifies that Print / Save PDF invokes the browser print workflow.

## Exit gate

1. TypeScript typecheck, all unit tests and production build pass.
2. Browser tests for the drawing issue workflow and project report save/print pass on the same commit.
3. DXF independent-parser acceptance remains green, including unit and layer metadata.
4. Project save/reopen preserves drawing sheets, annotations, revisions and report notes.
5. Review PDF output at its declared paper size and scale, and visually review representative DXF files in AutoCAD, QCAD or LibreCAD before asserting desktop compatibility.

No construction or as-built issue should be approved solely by an automated check. Missing survey data, design assumptions, review signatures and external standards checks must remain visible for responsible-engineer review. Passing CI is not commercial certification.

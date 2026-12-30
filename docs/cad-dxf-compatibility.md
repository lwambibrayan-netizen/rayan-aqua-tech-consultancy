# AquaCAD DXF interoperability

## Exchange contract

- Export format: ASCII DXF, AutoCAD 2000 / DXF R2000 (AC1015).
- Drawing units: `$INSUNITS` is written from project calibration. On import, recognized `$INSUNITS` values are detected when the project has no explicit calibration; an explicit project calibration takes precedence and a mismatch is reported.
- Geometry remains in drawing coordinates. Annotation coordinates and paper heights are converted using the effective metres-per-drawing-unit calibration.
- Entity records include R2000 subclass markers, unique handles, table-record handles, a handseed, and a Standard dimension style.
- Layer export includes colour, linetype, lineweight, visibility, lock and plot state. Supported linetypes are CONTINUOUS, DASHED, CENTER, HIDDEN and PHANTOM.
- Closed polylines and polyline bulges are retained.

## Supported import/export behavior

| DXF content | AquaCAD behavior |
|---|---|
| LINE, CIRCLE, LWPOLYLINE | Import/export as editable geometry |
| Legacy POLYLINE / VERTEX | Import as editable polyline, including bulges and closure |
| ARC | Import as a bulged polyline segment |
| TEXT, MTEXT | Import as editable text annotation; export as TEXT |
| Linear, aligned, angular, radial and diameter DIMENSION | Export as native DIMENSION entities with anonymous dimension blocks; annotation association metadata is retained in AquaCAD XDATA |
| BLOCK / INSERT | Export reusable BLOCK definitions and INSERT instances, including transforms and attribute definitions/values; import expands instances to editable geometry while preserving block identity and metadata |
| Nested BLOCK / INSERT | Recursively expand nested block primitives using insertion point, scale and rotation; detect cycles and enforce a depth limit |
| SPLINE | Import as editable sampled geometry while retaining the original native SPLINE record; an unchanged entity is re-emitted exactly, while an edited entity exports as its editable approximation |
| ELLIPSE | Import with ellipse parameters and editable sampled geometry while retaining the original native ELLIPSE record; an unchanged entity is re-emitted exactly |
| Polyline-boundary and edge-based HATCH | Import closed boundary geometry and preserve the original native HATCH record; unchanged hatches round-trip exactly. Edited closed boundaries can be exported with ANSI31, ANSI32, ANSI33 or SOLID fill |
| Attached XREF | Retain the source document and XREF metadata in the AquaCAD project; DXF export writes reusable local BLOCK/INSERT geometry and its transform rather than an external XREF link |
| SOLID, TRACE, 3DFACE | Import 2D boundary; Z/elevation is not retained |
| External XREF records and unsupported entities | External XREFs in a source DXF are not automatically resolved; skipped/unsupported entities produce warnings where detected |

## Explicit limitations

- Binary DXF is not supported by the current text-pair reader; use ASCII DXF export from the source CAD application.
- Native DWG read/write is not provided. It requires a compatible licensed DWG SDK or conversion service; DXF is the supported exchange format.
- SPLINE and ELLIPSE are represented by editable sampled geometry in the current 2D editor. The exact source DXF record is preserved for unchanged entities, but editing the approximation does not preserve the original NURBS control structure.
- An attached XREF is packaged as local BLOCK/INSERT geometry when exported to DXF. It is not a live external reference after that export.
- MINSERT arrays larger than 1,000 cells are rejected with a warning.
- SOLID, TRACE and 3DFACE import is 2D-only; Z/elevation is not retained.
- Unsupported or approximated entities must be reviewed before engineering use.
- Built-in plot style tables supported by the paper-layout renderer are color.ctb, monochrome.ctb, grayscale.ctb and screening-50.ctb.

## Verification record

The integrated OCCT upgrade is being verified with TypeScript, unit tests, production build, browser workflows and the independent ezdxf 1.4.5 parser/auditor. Passing a parser-level test does not by itself establish visual compatibility in every desktop CAD application.

A final visual open/save check in AutoCAD, QCAD or LibreCAD is still required before declaring full desktop-CAD compatibility.
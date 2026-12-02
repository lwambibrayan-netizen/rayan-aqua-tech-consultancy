# KJDraw integration

AquaCAD uses `@kanjieteam/kjdraw@1.0.0` as its native 2D drafting editor inside the existing AquaCAD V3 workspace shell.

- The V3 ribbon, command bar, project navigation, status bar and palettes remain the user-facing shell.
- KJDraw owns the 2D drawing canvas, native document, geometry editing, selection, history and DXF export.
- `kjdraw-engine-adapter.ts` migrates compatible AquaCAD primitives and style metadata into and out of KJDraw documents.
- Project saves persist the native KJDraw document alongside the AquaCAD compatibility model and water-engineering data.
- DXF/JSON geometry imports are inserted into the active KJDraw document; DXF export uses KJDraw's native writer.
- EPANET, GIS/PyQGIS, Three.js and OpenCascade remain separate engineering subsystems and are not replaced by KJDraw.

KJDraw is distributed under Apache-2.0. Its upstream license and notice are retained in this directory.

# Rayan aquaCAD — Volume 4: Tool Interaction Behavior Specification

> **Purpose:** Defines, for every tool named in Volumes 1–3, *how the user interacts with it*: prompt order, options, defaults, live preview, selection behavior, error handling, undo behavior, and acceptance tests. Volumes 1–3 say **what** each tool is; Volume 4 says **how it behaves**.
>
> **Precedence:** Volume 4 overrides Volumes 1–3 for interaction behavior only. All prompts below are original wording (not copied from any other product); localize via translation keys `cmd.<tool>.<prompt-id>`.
>
> **Honest completeness note:** This file covers every tool listed in Volumes 1–3 using one uniform template (Part G has the coverage matrix). Where a tool inherits behavior from another it says so. If you add a tool later, use the template in §1.13 — never ship a tool without all template fields.

---

## 1. Global Interaction Framework (applies to EVERY tool)

### 1.1 Notation used in this file
| Symbol | Meaning |
|---|---|
| `PT` | Point prompt: accepts every input type in §1.3 |
| `DIST` / `ANG` / `NUM` / `STR` / `YN` | Distance / angle / number / text / yes-no prompt |
| `SEL` | Object-selection loop (§1.6). `SEL(types)` restricts to object types |
| `PICK(type)` | Pick exactly one object of that type |
| `[A/B/C]` | Options; capital letters are the typed shortcut |
| `<x>` | Default value, accepted by Enter/Space |
| `→` | Next step |
| **P** / **O** / **V** / **E** / **U** / **T** | Prompt flow / Options / Preview-feedback / Errors / Undo / Tests |

### 1.2 Command lifecycle (state machine)
`Idle → Starting → Prompting(step n) → Executing → Done` with `Cancelled` reachable from any state via Esc.
1. **Start:** by ribbon click, alias, command-line text, menu, script, or API. If another command is active: a normal command *ends* the previous one (cancel, no commit of the pending step); a **transparent** command (flagged `'`) suspends it and resumes after.
2. **Prompting:** the active prompt text appears in the command line, in the dynamic-input tooltip (if enabled), and the status area. Options appear in brackets and are clickable.
3. **Executing:** the model change is applied inside one **transaction** (§1.8). On any failure the transaction rolls back and the model is unchanged.
4. **Done:** command ends, unless it is *repeating* (e.g., LINE chains, COPY multiple).
5. **Idle** shows `Command:` prompt; Enter/Space on empty input repeats the last command (§1.11).

### 1.3 Point input resolution order (MUST be identical in every tool)
Highest priority first:
1. **Typed coordinates** (`x,y[,z]`, `@dx,dy`, `@dist<angle`, `#x,y`, `dist<angle,z`, spherical).
2. **Object-snap override** (typed `END`, `MID`, … or Shift+right-click menu) for this pick only.
3. **Running object snap** (F3 set), with **Tab** cycling when several candidates overlap.
4. **Tracking vectors** (polar and object-snap tracking), snapping to the nearest vector.
5. **Ortho/polar constraint** relative to the last point (Shift temporarily inverts ortho).
6. **Grid snap** (if on).
7. **Raw cursor position.**
**Direct distance entry:** typing a number with a previous point defined moves that distance in the *current cursor direction* (ortho/polar constrained). With no previous point → `E01`-style notice "Pick a start point first".
**Unit parsing:** `5'6"`, `12.5mm`, `3 1/2`, `2*pi`, parameters by name (`width/2`). Invalid → `E17`.

### 1.4 Dynamic input behavior (when on)
- Pointer field shows coordinates (X,Y or distance<angle). **Dimension fields** show tool-specific values (length, angle, radius, width…).
- **Tab** moves to the next field; typing in a field *locks* it (lock icon); Enter accepts all fields. Locked fields persist while moving the mouse.
- **Down-arrow** opens the option list; arrow keys select; Enter chooses.
- Fields never block clicks; Esc closes the tooltip first, then cancels the command on second press.

### 1.5 Preview (rubber-band) rules
- Previews use a temporary overlay (dashed, accent color); they **never modify the document**.
- Refresh ≤ 16 ms; if a preview needs >50 ms (very large selections), show a simplified preview (bounding boxes) and display "Simplified preview".
- Preview respects snaps (shows the snapped result, not the raw cursor).
- Every tool states its preview under **V**.

### 1.6 Object selection inside commands (`SEL`)
- Prompt: `Select objects:`; after each action show `N found` / `N total`.
- **Accepted methods:** click; window (L→R, fully inside); crossing (R→L, touching); WP/CP (polygon); Fence (F); Lasso (drag); `ALL`; `Last`; `Previous`; `Group`; Add/Remove modes (`A`/`R`); `Multiple`; Shift+click = remove; `Cycle` via Shift+Space.
- **Pickfirst (noun-verb):** if objects were selected *before* the command and the command accepts them, the `Select objects` step is skipped. Tools marked **NOPF** ignore pre-selection.
- **Type filter:** objects of unsupported type are ignored; a notice `N objects skipped (type)` (`E07`) appears at the end of selection.
- **Locked layers:** selectable but **excluded from modification**, with notice `N objects on locked layers skipped` (`E08`). **Frozen/off layers:** not selectable. **Xref/block-in-xref objects:** selectable only by tools that support them; otherwise `E15`.
- **Finish:** Enter / Space / right-click ends the loop. If **zero valid objects** → notice `E06` and the command exits (no error dialog).
- **Esc** during selection cancels the entire command and clears highlights.
- Highlight: selected objects use the selection style; hover preview highlights the object under the cursor when no command is moving it.
- Selection limit (`SELECTIONLIMIT`): above it, show `E18` and keep the first N.

### 1.7 Switching options mid-command
Options are chosen by (a) typing the capital letters + Enter, (b) clicking the option in the command line, (c) right-click context menu, (d) Down-arrow in dynamic input. An option that opens a sub-prompt returns to the **same step** afterwards unless stated.

### 1.8 Undo/redo and transactions
- Every command = **one undo step** unless stated (e.g., LINE with 5 segments is one step; `U` inside LINE removes only the last segment while the command is active).
- Transparent commands (`'ZOOM`, `'PAN`, `'LAYER`…) are separate undo steps *only if they change the document* (layer changes do; zoom/pan do not).
- Failed commands leave **no undo entry**.
- `UNDO Begin/End` groups multiple commands; `UNDO Mark/Back` sets restore points.
- Undo restores exact prior state (verified by document hash in tests).

### 1.9 Standard error and notice codes
Messages are shown in the command line; critical ones also as a non-modal toast. The command **re-prompts the same step** after an input error; the model is never changed by an error.
| Code | Meaning | Default text |
|---|---|---|
| E01 | Invalid point/input format | "Invalid point. Enter x,y or pick a point." |
| E02 | Value must be > 0 | "Value must be greater than zero." |
| E03 | Value out of range | "Value must be between {min} and {max}." |
| E04 | Zero-size geometry | "Ignored: the result would have zero size." |
| E05 | Not coplanar / wrong plane | "Objects must lie on the current plane." |
| E06 | Nothing selected | "No objects selected." |
| E07 | Unsupported object type skipped | "{n} objects skipped (type not supported)." |
| E08 | On locked layer | "{n} objects on locked layers skipped." |
| E09 | On frozen/off layer | "Object is on a layer that is off or frozen." |
| E10 | No intersection / boundary / reference | "No boundary found." |
| E11 | No geometric solution | "No solution for the given inputs." |
| E12 | Result degenerate/self-intersecting | "Result would be invalid; operation cancelled." |
| E13 | Invalid or duplicate name | "Name is invalid or already in use." |
| E14 | Missing resource (font, linetype, block, style) | "{resource} not found; substituted/aborted." |
| E15 | Xref/read-only object | "Object cannot be edited (reference)." |
| E16 | Kernel failure (3D) | "Operation failed: {reason}. Model unchanged." |
| E17 | Cannot parse value/units | "Cannot read '{text}'." |
| E18 | Limit exceeded | "Limit of {n} exceeded." |
| E19 | Feature not licensed | "Not available in your edition." |
| E20 | User cancelled | (silent) |

### 1.10 Mouse, keyboard, touch conventions
| Input | During a command | Idle (no command) |
|---|---|---|
| Left click | Provide point / pick / choose option | Select object (replace) |
| Shift+click | Remove from selection / invert ortho | Add to selection |
| Right-click | Context menu (Enter, Cancel, Options, Snap overrides, Recent input, Pan, Zoom); *time-sensitive* mode: quick click = Enter, hold = menu | Default/edit menu |
| Double-click | — | Edit object (text → editor, hatch → editor, block → block editor, polyline → PEDIT, dimension text → in-place edit) |
| Middle drag / Space+drag | Pan (transparent) | Pan |
| Wheel | Zoom at cursor (transparent) | Zoom at cursor |
| Enter / Space | Accept default / end loop / repeat last (idle) | Repeat last command |
| Esc | Cancel option → cancel step → cancel command (one level per press as stated) | Clear selection |
| Ctrl | Toggle direction (arcs), cycle grip behaviors, add-with-copy in some tools | Subobject select (3D) |
| Touch | Tap = click; long-press = right-click; two-finger = pan/zoom; Apply/Cancel buttons shown on-screen for multi-step commands | |

### 1.11 Defaults memory, repeat, recent input
- **Sticky defaults:** values used last (radius, height, offset distance, fillet radius, etc.) become the next `<default>`; stored as system variables (e.g., `FILLETRAD`, `OFFSETDIST`, `TEXTSIZE`) and survive restart.
- **Repeat last command:** Enter/Space on empty line, right-click menu "Repeat", or `MULTIPLE <cmd>` to loop until Esc.
- **Recent input:** Down-arrow in the command line lists the last 20 inputs for the current prompt type.
- **Scripts/macros:** `\` pauses for user input; every prompt can be answered by script text; behavior identical to interactive.

### 1.12 Accessibility, localization, API parity
- Every prompt has a translatable key, a screen-reader label and a keyboard-only path.
- API call `app.run("aq.draw.circle", center=…, radius=…)` has the same validation and errors; missing arguments raise a `NeedsInput` result that lists the next prompt.

### 1.13 Template that every tool entry MUST fill
**ID · Alias · Ribbon location · Flags** (`T`=transparent, `NOPF`, `REP`=repeats until Enter) → **P** prompt flow → **O** options → **V** preview → **E** tool-specific errors → **U** undo notes → **T** acceptance tests (≥2).

---

## 2. DRAW TOOLS

### 2.1 LINE — `aq.draw.line` · `L` · Home ▸ Draw
**P:** 1 `PT first point or [Continue]` (Enter/Space on empty = Continue: start at the end of the last line/arc created; if last was an arc, first segment is tangent to it and its length is asked via `DIST`) → 2 `PT next point or [Undo]` → loop; after ≥2 segments `PT next point or [Close/Undo]`; Enter/Space/right-click→Enter ends.
**O:** `Undo` removes last segment and rewinds the rubber band. `Close` adds a segment to the first point and ends. `Continue` only at step 1.
**V:** Rubber-band line; dynamic fields: length, angle; ortho/polar lock lines; snap marker.
**E:** `E04` zero-length segment ignored (prompt continues); `E10` Continue with no previous object.
**U:** Whole chain = one step; `Undo` option inside the command is per-segment.
**T:** (1) `0,0` `100,0` `@0,50` Enter → 2 line objects with lengths 100 and 50. (2) `Close` after 3 points → 3 lines forming a triangle. (3) Clicking the same point twice → 1 notice `E04`, no object.

### 2.2 POLYLINE — `aq.draw.polyline` · `PL` · Home ▸ Draw
**P:** 1 `PT start point` → 2 `PT next point or [Arc/Close/Halfwidth/Length/Undo/Width]` → loop. **Arc sub-mode** replaces step 2 with `PT arc endpoint or [Angle/CEnter/CLose/Direction/Halfwidth/Line/Radius/Second point/Undo/Width]`; `Line` returns to line mode.
**O:** `Width` → `DIST starting width <current>` → `DIST ending width <starting>`; `Halfwidth` same with half values; `Length` → `DIST length` (continues in the direction of the previous segment; for arcs, tangent); `Close` joins to start and ends; `Undo` removes last segment; arc `Angle` → `ANG included angle` → endpoint or `Center/Radius`; `Direction` → `PT tangent direction`; `Second point` → 3-point arc.
**V:** Rubber-band segment with width; arc preview follows tangent by default.
**E:** `E04` zero-length; `E03` angle 0 or 360.
**U:** One step for the entire polyline; `Undo` option per segment.
**T:** (1) 4 clicks + `Close` → closed polyline, `cl=1`. (2) `Width` 5→5 then segment → width 5 recorded. (3) Arc by `CEnter` yields tangent continuity within 1e-9 rad when `Direction` default is used.

### 2.3 CIRCLE — `aq.draw.circle` · `C` · Home ▸ Draw (split button: variants)
**P (default center-radius):** `PT center or [3P/2P/Ttr]` → `DIST radius or [Diameter] <last>`.
**Variants:** `Center,Radius` / `Center,Diameter` (`DIST diameter`) · **2P:** `PT first end of diameter` → `PT second end` · **3P:** `PT first` → `PT second` → `PT third` (collinear → `E11`) · **Ttr:** `PICK(line/circle/arc) first tangent object` → `PICK second tangent object` → `DIST radius <last>`; when several tangent solutions exist, the one **nearest the pick points** is chosen; none → `E11` · **Ttt:** pick three tangent objects (via 3-point tangent snaps).
**V:** Circle follows cursor; radius field; tangent previews shown while hovering for Ttr/Ttt.
**E:** `E02` radius ≤ 0; `E11` no tangent circle; `E04` degenerate.
**U:** One step.
**T:** (1) center `0,0`, radius `25` → circle area π·625 ±1e-9. (2) 3P through `(0,0),(10,0),(5,5)` → center `(5,0)`, r=5. (3) Ttr with two perpendicular lines and r=10 → circle tangent to both, center 10 from each.

### 2.4 ARC — `aq.draw.arc` · `A` · Home ▸ Draw (split button, 11 modes)
**Default (3-point):** `PT start or [Center]` → `PT second point or [Center/End]` → `PT endpoint`.
**Modes and prompt orders:** Start-Center-End (`Start` → `Center` → `End or [Angle/chord Length]`) · Start-Center-Angle (`ANG included angle`) · Start-Center-Length (`DIST chord length`) · Start-End-Angle · Start-End-Direction (`PT tangent direction`) · Start-End-Radius (`DIST radius`) · Center-Start-End · Center-Start-Angle · Center-Start-Length · **Continue** (Enter at first prompt: starts at last line/arc endpoint, tangent; asks `PT endpoint`).
**O:** Arcs draw **counterclockwise** by default; hold **Ctrl** while picking the final point to flip direction. Included angle: positive = counterclockwise.
**V:** Arc preview updates per step; shows center, radius, included angle fields.
**E:** `E11` collinear 3 points; `E04` chord length 0; `E03` chord length > diameter.
**T:** (1) 3P `(0,0),(5,5),(10,0)` → radius 5, center `(5,0)`. (2) Continue after a line produces tangent arc (angle difference < 1e-9). (3) Ctrl flips direction.

### 2.5 ELLIPSE — `aq.draw.ellipse` · `EL` · Home ▸ Draw
**P (axis-end):** `PT axis endpoint or [Arc/Center]` → `PT other endpoint of axis` → `PT/DIST distance to other axis or [Rotation]`.
**Center:** `PT center` → `PT axis endpoint` → `PT/DIST other axis distance or [Rotation]`.
**Rotation:** `ANG rotation around major axis` (0–89.4°).
**Arc:** after defining the ellipse → `ANG/PT start angle or [Parameter]` → `ANG/PT end angle or [Parameter/Included angle]`.
**Isocircle:** appears as option when isometric snap is on: `PT center` → `DIST radius/diameter`.
**V:** Full ellipse preview; arc portion highlighted during Arc.
**E:** `E04` minor axis 0; `E03` rotation ≥ 89.4°.
**T:** axis `(0,0)-(10,0)`, other distance 5 → ellipse a=5,b=2.5.

### 2.6 RECTANGLE — `aq.draw.rect` · `REC` · Home ▸ Draw
**P:** `PT first corner or [Chamfer/Elevation/Fillet/Thickness/Width]` → `PT other corner or [Area/Dimensions/Rotation]`.
**O:** `Chamfer` → `DIST first <0>` → `DIST second <first>`; `Fillet` → `DIST radius <0>`; `Width` → `DIST line width <0>`; `Elevation`, `Thickness` (3D). `Dimensions` → `DIST length` → `DIST width` → then pick the quadrant by moving/clicking. `Area` → `NUM area` → `[Length/Width]` → `DIST` → derives the other side. `Rotation` → `ANG` or `PT` (two points define the angle).
**Result:** a closed polyline (4 or 8 vertices with chamfer/fillet), flagged `rc=1`.
**V:** rectangle preview with W×H fields.
**E:** `E04` zero width/height; `E03` fillet radius larger than half the shorter side (auto-limited with notice).
**T:** corners `0,0` `100,50` → area 5000; `Dimensions` 100×50 clicked in +X+Y → same; `Fillet 5` → 8 vertices.

### 2.7 POLYGON — `aq.draw.polygon` · `POL` · Home ▸ Draw
**P:** `NUM number of sides <last>` (3–1024) → `PT center or [Edge]` → `[Inscribed/Circumscribed] <last>` → `DIST/PT radius`.
**Edge:** `PT first endpoint of edge` → `PT second endpoint`.
**V:** polygon preview with orientation locked to the cursor; shows radius.
**E:** `E03` sides out of range; `E02` radius ≤ 0.
**T:** 6 sides, circumscribed, radius 10 → apothem 10, edge 11.547.

### 2.8 SLOT — `aq.draw.slot` · — · Home ▸ Draw
**P:** `PT center of first end` → `PT center of second end` → `DIST slot width`. Options: `[Center-to-center/Overall]` toggle changes how length is read. Result: closed polyline with two arcs.
**E:** `E04` width 0; `E02` negative.
**T:** centers 40 apart, width 10 → total length 50.

### 2.9 SPLINE — `aq.draw.spline` · `SPL` · Home ▸ Draw (Fit / CV)
**P:** `PT first point or [Method/Knots/Object]` → `PT next point or [start Tangency/toLerance]` → loop `PT next or [end Tangency/toLerance/Undo/Close]`.
**O:** `Method` toggles Fit/CV (control vertices, degree 1–10 `<3>`); `Knots` (Chord/Square root/Uniform); `Object` converts a selected polyline into a spline (`PICK(polyline)`; prompt `Delete original? [Yes/No] <Yes>`); `toLerance` → `DIST fit tolerance <0>`; `Close` joins smoothly.
**V:** smooth preview curve updates per point.
**E:** `E03` too few points for degree; `E04` duplicate consecutive points ignored.
**T:** 4 fit points → curve passes through all within 1e-6.

### 2.10 XLINE / RAY — `aq.draw.xline`, `aq.draw.ray` · `XL` · Home ▸ Draw
**XLINE P:** `PT through point or [Hor/Ver/Ang/Bisect/Offset]` → `PT through point` (repeats until Enter). **Hor/Ver:** `PT through point`. **Ang:** `ANG` or `[Reference]` → `PT through point`. **Bisect:** `PT angle vertex` → `PT angle start` → `PT angle end`. **Offset:** `DIST offset or [Through]` → `PICK(line)` → `PT side`.
**RAY P:** `PT start point` → `PT through point` (repeats).
**V:** infinite line clipped to view.
**T:** Hor through `(0,5)` → y=5 line; Bisect of 90° → 45° direction.

### 2.11 MLINE — `aq.draw.mline` · `ML` · Home ▸ Draw
**P:** `PT start or [Justification/Scale/STyle]` → `PT next or [Undo]` → `PT next or [Close/Undo]`. `Justification [Top/Zero/Bottom] <Top>`; `Scale NUM <1>`; `STyle STR style name or [?]`.
**E:** `E14` style not found.
**T:** two-element style, scale 2 → offset doubled.

### 2.12 POINT / DIVIDE / MEASURE — `aq.draw.point` etc.
**POINT P:** `PT location` (REP until Esc). Point style from `PDMODE`/`PDSIZE`.
**DIVIDE P:** `PICK(line/arc/circle/polyline/spline)` → `NUM number of segments or [Block]` (2–32767) → if `Block`: `STR block name` → `[Align block with object? Yes/No] <Yes>` → `NUM segments`.
**MEASURE P:** same with `DIST segment length`.
**E:** `E14` block not found; `E03` out of range.
**T:** DIVIDE a 100-length line by 4 → 3 points at 25, 50, 75.

### 2.13 DONUT — `aq.draw.donut` · `DO`
**P:** `DIST inside diameter <last>` → `DIST outside diameter <last>` → `PT center` (REP) → Enter ends. Inside 0 = solid disc.
**E:** `E03` outside ≤ inside.
**T:** 5/10 → two concentric circles' annulus width 2.5.

### 2.14 HELIX — `aq.draw.helix`
**P:** `PT center of base` → `DIST base radius` → `DIST top radius <base>` → `DIST height or [Axis endpoint/Turns/tUrn height/tWist]`. **Turns:** `NUM turns <3>` (0.01–500); **tWist** `[CCW/CW]`.
**T:** radius 10, height 30, 3 turns → pitch 10.

### 2.15 HATCH / GRADIENT — `aq.draw.hatch`, `aq.draw.gradient` · `H`, `GD` · Home ▸ Draw
**P:** On start, the **Hatch Creation** contextual tab opens. Prompt: `PT internal point or [Select objects/seTtings]`.
- **Pick internal point:** boundary is detected by tracing the nearest closed loop around the point using visible, unlocked objects, honoring **gap tolerance** (0–5000). While hovering with **Preview** on, the live hatch fill appears under the cursor.
- **Select objects:** `SEL(closed objects)` to define boundaries directly.
- Multiple areas can be added before Enter.
- **Contextual tab fields:** pattern (library/user-defined/solid), scale, angle, origin (pick or presets), **Associative** (on), **Annotative**, island detection (**Normal/Outer/Ignore**), draw order (behind boundary/back/front), **Gap tolerance**, **Separate hatches**, transparency, layer, color/background color, double (user-defined).
- **Enter/Close Hatch Creation** commits.
**V:** live preview; unclosed boundary → red circles at gaps (up to 10).
**E:** `E10` "Boundary not closed" with marked gaps and suggestion "Increase gap tolerance to {x}"; `E14` pattern missing.
**U:** One step for all areas created in the session.
**T:** Pick inside a rectangle containing a circle with island Normal → hatch with a hole; moving the boundary updates the hatch (associative).

### 2.16 BOUNDARY / REGION — `aq.draw.boundary`, `aq.draw.region` · `BO`, `REG`
**BOUNDARY P:** Dialog/palette: `[Object type: Polyline/Region]`, `Island detection`, `Boundary set: Current viewport / New`, → `PT internal point` (REP) → Enter. **REGION P:** `SEL(closed curves)`.
**E:** `E10` not closed; `E12` self-intersecting loop.
**T:** pick inside closed shape → polyline created matching the loop; REGION of rectangle → area 5000.

### 2.17 REVCLOUD — `aq.draw.revcloud` · `REVC` · Draw/Annotate
**P:** `PT start point or [Arc length/Object/Rectangular/Polygonal/Freehand/Style/Modify]` default Freehand. **Rectangular:** two corners. **Polygonal:** points then Enter. **Freehand:** drag; closing when the cursor returns near start (auto-close tolerance 5 px) or Enter. **Object:** `PICK(closed object)` → `Reverse direction? [Yes/No] <No>`. **Arc length:** `DIST min <last>` → `DIST max <2×min>` (max ≤ 3×min). **Modify:** `PICK(cloud)` → `PT/Reverse/Delete side`.
**T:** rectangular cloud 100×60 with arc length 5 → arcs count ≥ 40.

### 2.18 WIPEOUT — `aq.draw.wipeout`
**P:** `PT first point or [Frames/Polyline]` → `PT next point or [Undo]` → `PT next or [Close/Undo]`. **Polyline:** `PICK(closed polyline)` → `Erase polyline? [Yes/No] <No>`. **Frames:** `[ON/OFF/Display but no plot]`. Draws mask above lower draw-order objects.
**T:** rectangle wipeout hides text beneath; Frames OFF hides border.

### 2.19 TABLE — `aq.draw.table` · `TB`
**P:** Dialog: style, insertion (specify insertion point / window), rows/columns, row height, column width; → `PT insertion point` (or two corners for window) → table placed with first cell in edit mode (opens text editor). Tab moves between cells; Enter inside a cell = new line; Ctrl+Enter commits and moves down.
**O:** data link (`From a data link`), data extraction.
**E:** `E14` style missing; `E03` rows/cols out of range (1–1000).
**T:** 3×4 table at `0,0`; typing in cell (1,1) retains text; Tab → cell (1,2).

### 2.20 SKETCH (freehand) — `aq.draw.sketch` (MAY)
**P:** `PT start` (click = pen down; click again = pen up) → move to draw; `Type [Polyline/Spline/Line]`, `Increment <1>`, `Tolerance <0.5>`; `Accept` on Enter, `Discard` on Esc. **T:** freehand stroke simplifies within tolerance.

### 2.21 POINT-STYLE, DIVIDE and other draw helpers (short form)
`PTYPE` dialog changes `PDMODE/PDSIZE`: choose style tile (20 styles), size (absolute/% of screen); applies to all points; OK/Cancel; live preview.

---

## 3. MODIFY TOOLS

> Common rule for all Modify tools: if objects are pre-selected and the tool is not **NOPF**, the `SEL` step is skipped. Objects on locked layers are excluded with `E08`. Xref objects → `E15`. Result geometry is validated; a degenerate result → `E12`, command cancelled, model unchanged.

### 3.1 ERASE — `aq.mod.erase` · `E` · Home ▸ Modify
**P:** `SEL` → Enter. Pre-selected objects are erased immediately when Delete key is pressed (no command prompt).
**V:** selected objects dim while the prompt is active.
**E:** `E06` none selected.
**U:** one step; `OOPS` restores the last erased set.
**T:** select 3 objects, ERASE → count −3; undo restores exactly.

### 3.2 COPY — `aq.mod.copy` · `CO` · Home ▸ Modify · REP
**P:** `SEL` → `PT base point or [Displacement/mOde]` → `PT second point or [Array/Exit/Undo] <Exit>` (loop; each click = one copy) → Enter/Exit ends.
**O:** `Displacement` → `PT vector` (the vector is the displacement from origin); `mOde [Single/Multiple]` (Multiple default; Single copies once and ends); `Array` → `NUM number of items` → `[Fit/second point]` (Fit: total span; second point: spacing); `Undo` removes the last copy.
**V:** ghost copy attached at cursor; for Array, all ghost copies.
**E:** `E04` zero displacement ignored.
**U:** one step for the whole command (all copies).
**T:** copy a circle with base `0,0`, targets `10,0` and `20,0` → 2 copies; `Array 4 Fit` over 90 → spacing 30.

### 3.3 MOVE — `aq.mod.move` · `M` · Home ▸ Modify
**P:** `SEL` → `PT base point or [Displacement]` → `PT second point <use first as displacement>`. Enter at second point = treat the base-point values as displacement.
**V:** ghost objects follow cursor; dynamic fields dx, dy, distance, angle.
**E:** `E04` zero displacement (no change, notice).
**T:** move a line from `(0,0)` by `@5,5` → endpoints shift 5,5; associative dimensions update.

### 3.4 ROTATE — `aq.mod.rotate` · `RO` · Home ▸ Modify
**P:** `SEL` → `PT base point` → `ANG rotation angle or [Copy/Reference]`.
**O:** `Copy` keeps originals; `Reference` → `ANG reference angle <0>` (or two points) → `ANG new angle or [Points]`. Positive angle = counterclockwise (respects `ANGDIR`).
**V:** ghost rotates live; angle field; base point marker.
**T:** rotate a line `(0,0)-(10,0)` about `0,0` by 90 → `(0,0)-(0,10)`. Reference 30→60 rotates by 30.

### 3.5 SCALE — `aq.mod.scale` · `SC` · Home ▸ Modify
**P:** `SEL` → `PT base point` → `DIST/NUM scale factor or [Copy/Reference]`.
**O:** `Reference` → `DIST reference length <1>` → `DIST new length or [Points]`. `Copy` keeps originals. Uniform only.
**V:** ghost scales with cursor distance from base point.
**E:** `E02` factor ≤ 0; `E03` factor result beyond model limits.
**T:** scale a circle r=5 by 2 → r=10; Reference 10→25 → factor 2.5. Annotative text height unchanged by geometric scale.

### 3.6 MIRROR — `aq.mod.mirror` · `MI` · Home ▸ Modify
**P:** `SEL` → `PT first point of mirror line` → `PT second point` → `[Yes/No] Erase source objects? <No>`.
**Options:** system variable `MIRRTEXT` (0 = text not mirrored, default).
**V:** mirrored ghost updates with the axis line.
**E:** `E04` coincident axis points.
**T:** mirror a point `(5,2)` about the Y axis → `(-5,2)`.

### 3.7 STRETCH — `aq.mod.stretch` · `S` · Home ▸ Modify · NOPF
**P:** `SEL(crossing/crossing-polygon only)` — objects *fully inside* the window **move**, objects *crossed* by the window **stretch** (their vertices inside the window move) → `PT base point or [Displacement]` → `PT second point`.
**V:** ghost shows stretched geometry.
**E:** `E07` windows that include no vertex; blocks/text move only (never stretched).
**T:** stretch the right edge of a rectangle by `@10,0` → width +10.

### 3.8 OFFSET — `aq.mod.offset` · `O` · Home ▸ Modify · REP
**P:** `DIST offset distance or [Through/Erase/Layer] <last>` → `PICK(line/arc/circle/ellipse/polyline/spline/xline) object or [Exit/Undo]` → `PT point on the side to offset or [Exit/Multiple/Undo]` → loops to `PICK`.
**O:** `Through` → pick object, then `PT through point` (distance taken from that point); `Erase [Yes/No] <No>` deletes source; `Layer [Current/Source] <Source>`; `Multiple` repeats the side pick to create multiple offsets; `Undo` removes last offset. Enter ends.
**Behavior:** new object matches the source type; offsetting closed shapes outward/inward adjusts radius; polyline segments trimmed/extended at corners using `OFFSETGAPTYPE` (0 extend, 1 fillet, 2 chamfer); collapsing result (radius ≤ 0 or zero-length segments) → `E12`.
**V:** offset preview follows the cursor side.
**E:** `E02` distance ≤ 0; `E12` collapse; `E11` offset side ambiguous (cursor on the object).
**U:** each offset is one undo step *within* the command via `Undo` option; whole command = one step.
**T:** offset a circle r=10 by 3 inward → r=7; offset a 100×50 rectangle outward 5 → 110×60, corners sharp; offset a line with Through works.

### 3.9 TRIM — `aq.mod.trim` · `TR` · Home ▸ Modify · REP
**P:** `SEL cutting edges or <select all>` (Enter = all objects are potential edges) → `PICK object to trim or Shift-pick to extend or [Fence/Crossing/Project/Edge/eRase/Undo]` → loop until Enter.
**O:** `Fence` → drag fence; objects crossed are trimmed. `Crossing` → window; `Project [None/Ucs/View] <UCS>`; `Edge [Extend/No extend] <No extend>` (extend uses imaginary extension of edges); `eRase` → pick objects to delete; `Undo` reverts the last trim. **Shift+pick** extends instead of trims.
**Behavior:** the clicked portion between the nearest edge intersections is removed; a closed shape with a single intersection → `E10`; polylines are split into polylines (width preserved).
**V:** hover shows the portion that will be removed (red dashed); invalid targets show a "not trimmable" cursor.
**E:** `E10` no cutting edge crosses the object; `E07` unsupported type (blocks, text).
**T:** two crossing lines; trimming one overhang removes only that part; trimming an arc against two lines removes the picked arc segment; `Fence` across 5 lines trims all in one step.

### 3.10 EXTEND — `aq.mod.extend` · `EX` · Home ▸ Modify · REP
**P:** `SEL boundary edges or <select all>` → `PICK object to extend or Shift-pick to trim or [Fence/Crossing/Project/Edge/Undo]`.
**Behavior:** extends the nearest end of the picked object to the nearest boundary; if none exists → `E10`. Wide polylines taper to the boundary when `[Taper]` default is on.
**V:** hover previews the extended segment.
**T:** line ending short of a vertical line extends to it exactly (error < 1e-9).

### 3.11 FILLET — `aq.mod.fillet` · `F` · Home ▸ Modify
**P:** `PICK first object or [Undo/Polyline/Radius/Trim/Multiple]` → `PICK second object or Shift-pick to apply corner` (Shift = apply zero-radius corner).
**O:** `Radius` → `DIST <last>`; `Trim [Trim/No trim] <Trim>`; `Polyline` → `PICK(polyline)` → fillets *all* vertices with the current radius; `Multiple` repeats the pick pair; `Undo`.
**Behavior:** lines, arcs, circles, polylines, splines, xlines; radius 0 produces a sharp corner (trim/extend to intersection); parallel lines → arc of radius = half the distance; if the radius is too large → `E03` with the maximum allowed value.
**V:** preview arc between picks.
**E:** `E11` objects cannot be filleted (parallel with non-matching radius), `E03` radius too large.
**T:** two perpendicular lines, radius 10 → arc tangent to both within 1e-9; radius 0 → sharp corner.

### 3.12 CHAMFER — `aq.mod.chamfer` · `CHA` · Home ▸ Modify
**P:** `PICK first line or [Undo/Polyline/Distance/Angle/Trim/mEthod/Multiple]` → `PICK second line (Shift = corner)`.
**O:** `Distance` → `DIST first <last>` → `DIST second <first>`; `Angle` → `DIST length along first line` → `ANG angle with first line`; `Method [Distance/Angle]`; `Trim`; `Polyline`; `Multiple`.
**E:** `E03` distance exceeds segment length; `E11` parallel lines.
**T:** two perpendicular lines, 5/5 → bevel of length 7.071.

### 3.13 BLEND — `aq.mod.blend` · — · Home ▸ Modify
**P:** `PICK first curve or point on it` → `PICK second curve` → `Continuity [Tangent/Smooth] <Tangent>` (options shown after both picks).
**Result:** a spline joining ends with G1 (Tangent) or G2 (Smooth) continuity.
**E:** `E11` curves intersect or are closed.
**T:** two lines on one axis, 10 apart → straight connecting spline when tangent.

### 3.14 BREAK / BREAK AT POINT — `aq.mod.break` · `BR`
**P:** `PICK object to break` (the pick point becomes the first break point) → `PT second break point or [First point]`. `First point` → `PT first break point` → `PT second break point`. Typing `@` as second point = break at one point (creates two objects with a zero gap). **BREAKATPOINT:** `PICK object` → `PT break point`.
**Behavior:** circles break counterclockwise from first to second point into an arc; closed polylines open.
**E:** `E10` second point not on the object (projected to nearest).
**T:** break a 100 line from 30 to 60 → segments 0–30 and 60–100.

### 3.15 JOIN — `aq.mod.join` · `J` · Home ▸ Modify
**P:** `SEL source object or objects to join` (first object = source; for lines/arcs/polylines/splines accept multiple).
**Behavior:** collinear lines → one line; co-circular arcs → arc (or circle `[Close]` option); connected line/arc/poly/spline chain → polyline or spline (within tolerance); gap > tolerance → `E10` skip.
**T:** three connected lines → 1 polyline with 4 vertices.

### 3.16 LENGTHEN — `aq.mod.lengthen` · `LEN`
**P:** `PICK(line/arc/polyline/spline) or [DElta/Percent/Total/DYnamic]` (pick shows current length/angle) → option sub-prompts: `Delta` → `DIST delta length` (or `Angle`) → `PICK object to change` (REP); `Percent` → `NUM percent` (>0); `Total` → `DIST total length` (or `Angle`) → pick; `Dynamic` → pick, then drag endpoint.
**E:** `E02` result length ≤ 0.
**T:** line length 10, Delta +5 → 15; Percent 50 → 5.

### 3.17 EXPLODE — `aq.mod.explode` · `X` · Home ▸ Modify
**P:** `SEL` (blocks, polylines, dimensions, hatches, mleaders, regions, tables, 3D solids → surfaces).
**Behavior:** one-level explode; blocks marked non-explodable → `E07` skip; polyline → lines/arcs (width lost, notice); dimension → lines + text; hatch → lines/arcs (associativity lost); nested blocks remain blocks.
**T:** exploding a rectangle polyline → 4 lines; undo restores a single polyline.

### 3.18 ALIGN — `aq.mod.align` · `AL`
**P:** `SEL` → `PT first source point` → `PT first destination point` → `PT second source point` → `PT second destination point` → `PT third source point or <continue>` (2-point: `Scale objects based on alignment points? [Yes/No] <No>`).
**V:** live ghost.
**E:** `E11` source points collinear for 3-point mode.
**T:** two-point align with scale Yes: segment length 10→20 scales factor 2.

### 3.19 REVERSE — `aq.mod.reverse`
**P:** `SEL(line/polyline/spline/helix)` → reverses vertex order (direction arrows/linetype phase flip). **T:** start/end swapped.

### 3.20 OVERKILL — `aq.mod.overkill`
**P:** `SEL` → dialog: tolerance `<1e-6>`, ignore properties (color/layer/linetype/lineweight/transparency/…), options (*optimize segments within polylines*, *ignore polyline segment width*, *do not break polylines*, *combine collinear overlapping objects*, *combine end-to-end*, *maintain associative objects*) → OK → report: `{n} duplicate objects deleted, {m} overlapping objects merged`.
**T:** two identical lines overlap → 1 remains.

### 3.21 DRAWORDER — `aq.mod.draworder` · `DR`
**P:** `SEL` → `[Above object/Under object/Front/Back] <Back>`; Above/Under → `PICK reference object`. Companion `TEXTTOFRONT`/`HATCHTOBACK` options.
**T:** bring text to front above a wipeout.

### 3.22 ARRAY (rectangular, polar, path) — `aq.mod.array.rect` / `.polar` / `.path` · `AR` · Home ▸ Modify
**Common:** `SEL` → type prompt `[Rectangular/PAth/POlar] <Rectangular>` → type-specific prompts → on completion the **Array Editor** contextual tab opens (live edit; Enter or *Close Array* commits).
**Rectangular P:** `[Base point/Angle/Count] <Count>` → `NUM rows` → `NUM columns` → `[Spacing/Unit cell]` → `DIST row spacing` → `DIST column spacing`; also **levels** (3D) and `Associative [Yes/No] <Yes>`; grips adjust spacing/counts.
**Polar P:** `PT center point` (or `[Base point/Axis of rotation]`) → `NUM number of items` → `ANG angle to fill <360>` (positive = counterclockwise) → `[Rotate items <Yes>/Row/Levels]`.
**Path P:** `PICK(path curve)` → `NUM items` or `[Method: Divide/Measure]` → `DIST spacing` → `[Align items <Yes>/Z direction]`.
**Associative arrays:** one object; `Edit source` (`ARRAYEDIT` → pick one item, edit in place), `Replace item`, `Reset`; explode converts to independent objects.
**E:** `E03` items < 1 or too many (>100000 → `E18`).
**T:** 3×4 array with spacing 10 → 12 items, last at `(30,20)` offset; polar 6 items over 360 → 60° spacing.

### 3.23 PEDIT (polyline edit) — `aq.mod.pedit` · `PE`
**P:** `PICK(polyline) or [Multiple]` (a line/arc offers `Convert to polyline? [Yes/No]`) → `Enter an option [Close/Open/Join/Width/Edit vertex/Fit/Spline/Decurve/Ltype gen/Reverse/Undo]`.
**Join:** `SEL objects to join` → `Join type [Extend/Add/Both]` and fuzz distance `<0>`; **Width** → `DIST width for all segments`; **Edit vertex** sub-menu `[Next/Previous/Break/Insert/Move/Regen/Straighten/Tangent/Width/eXit]` with an on-screen `X` marker; **Fit/Spline** curve fitting; **Decurve** removes; **Ltype gen** toggles continuous linetype pattern.
**T:** join 4 connected lines into one closed polyline; Fit produces arcs tangent at vertices.

### 3.24 SPLINEDIT — `aq.mod.splineedit` · `SPE`
**P:** `PICK(spline)` → `[Close/Join/Fit data/Edit vertex/convert to Polyline/Reverse/Undo]`. **Fit data:** `[Add/Close/Delete/Kink/Move/Purge/Tangents/toLerance/eXit]`; **Edit vertex:** `[Add/Delete/Elevate order/Move/Weight/eXit]`.
**T:** Elevate order 3→5 keeps curve shape within 1e-6.

### 3.25 HATCHEDIT — `aq.mod.hatchedit` · `HE`
**P:** `PICK(hatch)` → opens the **Hatch Editor** tab with the same fields as HATCH. Changes apply live; `Recreate boundary` (`PICK`-then `Associate? [Yes/No]`). Double-click a hatch also opens it.
**T:** change scale 1→2 doubles pattern spacing.

### 3.26 GROUP / UNGROUP — `aq.mod.group` · `G`
**P:** `GROUP`: `SEL` → `STR group name or [Name/Description]` (unnamed groups allowed) → group created; groups are selected as a whole when *group selection* is on (Ctrl+H toggles). `UNGROUP`: `PICK(group member)` → group removed, objects remain.
**E:** `E13` duplicate name.
**T:** grouping 3 objects then clicking one selects all three.

### 3.27 MATCHPROP — `aq.mod.matchprop` · `MA` · Home ▸ Properties
**P:** `PICK source object` (settings dialog available via `[Settings]`: choose Basic [color, layer, linetype, linetype scale, lineweight, transparency, plot style, thickness] and Special [dimension, text, hatch, polyline, viewport, table, multileader] ) → `PICK destination objects or [Settings]` (REP until Enter).
**V:** cursor shows a paintbrush; destination highlights on hover.
**E:** `E08` locked layer destinations skipped; `E07` incompatible special properties silently ignored for unrelated types.
**T:** copy layer+color from A to B; B becomes A's.

### 3.28 PROPERTIES palette / CHPROP — `aq.mod.properties` · `PR` · Ctrl+1
**Behavior:** palette shows common properties for the selection; dropdown "All (N)" filters by type; editing a field applies immediately as one undo step; numeric fields accept units/expressions; invalid input reverts with `E17`; read-only fields grayed. Quick Select button opens QSELECT; Toggle PICKADD; Select-objects button starts `SEL`.
**T:** change radius of a selected circle in palette → geometry updates; multi-select shows `*VARIES*`.

### 3.29 FLATTEN / SCALETEXT / JUSTIFYTEXT (Express-style)
**FLATTEN:** `SEL` → `Remove hidden lines? [Yes/No] <No>` → sets Z to 0. **SCALETEXT:** `SEL(text/mtext/attdef)` → `[Existing/Left/Center/Middle/Right/TL…/Fit/Align] <Existing>` base point → `DIST new height or [Match/Scale factor]`. **JUSTIFYTEXT:** `SEL` → justification list → text moves so its visible position stays put.
**T:** SCALETEXT ×2 doubles height keeping the base point fixed.

### 3.30 GRIPS (direct manipulation) — `aq.mod.grips`
**Behavior:** select an object (no command active) → grips appear (cool/blue). Hover = hover color + tooltip. Click a grip → **hot** (red) and **stretch** mode starts.
- **Mode cycling:** Space/Enter/right-click cycles `STRETCH → MOVE → ROTATE → SCALE → MIRROR`. Options in each mode: `[Base point/Copy/Undo/eXit]`; ROTATE `[Reference]`; SCALE `[Reference]`; MIRROR `[Copy]` with `PT second point of mirror line`.
- **Ctrl** while hovering a multifunctional grip cycles its menu (e.g., polyline vertex: Stretch vertex / Add vertex / Remove vertex; segment midpoint: Stretch / Add vertex / Convert to arc; line endpoint: Stretch / Lengthen).
- **Shift+click** multiple grips → all become hot and move together.
- **Dynamic input** shows length/angle/radius values editable by typing.
- Grips on locked layers are not shown; grips inside blocks only if `GRIPBLOCK=1`.
- **Esc** exits grip editing; the object remains selected. One undo step per grip operation.
**E:** `E12` degenerate result reverts.
**T:** drag a line endpoint to `(10,10)`; polyline add-vertex inserts at midpoint and splits segment.

### 3.31 SELECTSIMILAR / QSELECT / FILTER — selection helpers
**SELECTSIMILAR:** pre-select ≥1 object → command selects all of the same type matching **settings** (color, layer, linetype, linetype scale, lineweight, plot style, object style, name) → `N found`. **QSELECT dialog:** apply to *Entire drawing / Current selection*; object type; property; operator (Equals/Not equal/>/</Select all); value; `Include in new selection set / Exclude`; `Append to current selection set`. **FILTER:** list of conditions (type + property tests, grouped AND/OR), save/load named filters; `Apply` → `SEL` within them.
**T:** QSELECT circles with radius > 5 returns the right set.

---

## 4. TEXT, DIMENSION & ANNOTATION TOOLS

> Common rules: new annotation objects use the **current text/dimension/leader style**, **current layer**, and **current annotation scale** if annotative. Typed text accepts Unicode and the control codes `%%c` (⌀), `%%d` (°), `%%p` (±). Missing fonts → `E14` with substitution (never blank text).

### 4.1 TEXT (single line) — `aq.ann.text` · `DT` · Home/Annotate ▸ Text
**P:** `PT start point of text or [Justify/Style]` → `DIST height <style height or last>` (skipped if the style has a fixed non-zero height) → `ANG rotation angle <0>` (skipped for 'Align'/'Fit') → in-place editor opens: type text; **Enter** = new line (a new, separate text object placed below); **Enter on an empty line** or **click elsewhere** ends; **Esc** cancels the current line (previous lines kept).
**O:** `Justify` → `[Align/Fit/Center/Middle/Right/TL/TC/TR/ML/MC/MR/BL/BC/BR]`: Align → `PT first end` → `PT second end` (height auto); Fit → two points + `DIST height`; Center/Middle/Right → `PT point` then height/rotation. `Style` → `STR style name or [?]` (`?` lists styles).
**V:** the text preview follows the cursor; height shown in dynamic input; justification handle drawn at the insertion point.
**E:** `E02` height ≤ 0; `E14` missing font/style; `E04` empty text discarded.
**U:** the whole text session = one step.
**T:** start `10,10`, height 2.5, rotation 0, type "Hello" → text object at `(10,10)` height 2.5; Justify Center centers about the point; empty text creates nothing.

### 4.2 MTEXT (multiline) — `aq.ann.mtext` · `T` · Home/Annotate ▸ Text
**P:** `PT first corner or [Height/Justify/Line spacing/Rotation/Style/Width/Columns]` → `PT opposite corner or [Height/Justify/Line spacing/Rotation/Style/Width/Columns]` (a rectangle defines the wrapping width) → the **in-place editor** opens (ruler + the **Text Editor** contextual tab).
**Editor behavior:**
- Typing wraps at the box width; the box auto-grows downward; drag the grips to resize width/height.
- **Contextual tab panels:** Style (text style, annotative), Formatting (font, size, bold, italic, underline, overline, strikethrough, color, background mask, uppercase/lowercase), Paragraph (justification 9-way, bullets/numbering, line spacing, indents, tabs, distribute, justify), Insert (columns, symbols menu, fields), Tools (find & replace, import text, auto-capitalize), Spell check, Options (ruler, undo/redo, character set), **Close**.
- **Stacked fractions:** type `1/2` + Space → auto-stack prompt (`AutoStack` Always/Never/Prompt); `^` stacks tolerances; `#` diagonal fractions.
- **Symbols:** `%%c %%d %%p`, plus a symbol palette (degree, plus-minus, diameter, almost equal, angle, boundary line, centerline, delta, electrical phase, flow line, identity, initial length, monument line, not equal, ohm, omega, property line, subscript 2, squared, cubed).
- **Columns:** `[No columns/Static/Dynamic]` with width and gutter.
- **Commit:** click outside, Ctrl+Enter, or *Close Text Editor*. **Esc** discards only if nothing was typed; otherwise commits (prevents data loss) — a toast shows "Text saved; use Undo to remove".
**V:** the dashed text box; the ruler shows indents/tabs.
**E:** `E14` missing font; `E03` width less than one character (auto-corrected).
**T:** type "Line1⏎Line2" in a 40-wide box → one mtext with 2 paragraphs; resize box → text re-wraps; stacking `1/2` produces a stacked fraction.

### 4.3 TEXTEDIT — `aq.ann.textedit` · double-click on text · REP
**P:** `PICK(text/mtext/attdef/dimension text/mleader text) or [Undo/Mode]` → opens the matching editor; after closing returns to `PICK` (REP) until Enter. **Mode** `[Single/Multiple] <Multiple>`.
**T:** double-click text → editor with caret at end; changing text updates dimensions that use it as override.

### 4.4 TEXTSTYLE dialog — `aq.ann.textstyle` · `ST` · Annotate ▸ Text
**Behavior (dialog):** list of styles with preview; **New** (`STR name` — `E13` if duplicate), **Rename**, **Delete** (blocked for styles in use → `E13` "style in use"; `Purge` option); fields: font name, font style, **annotative** checkbox, match orientation to layout, height (0 = ask), effects (upside down, backwards, vertical), width factor (0.01–100), oblique angle (−85…85); **Set current**, **Apply**, **Close**. Live preview updates on every change; Apply updates existing text.
**E:** `E14` font not found; `E03` out-of-range values.
**T:** change width factor to 0.8 → all text in that style narrows.

### 4.5 SPELL / FIND / FIELD — text utilities
**SPELL:** `SEL` or all → highlights each misspelling with suggestions panel: `Change/Change all/Ignore/Ignore all/Add to dictionary/Suggestions`; dictionary language selectable.
**FIND (and replace):** panel with `Find what`, `Replace with`, `Search in [Entire drawing/Current selection/Current space]`, options (match case, whole words, include blocks/dimension text/hyperlinks/table text); buttons Find, Replace, Replace all, Select all; zooms to the result.
**FIELD:** insert via MText editor (Insert ▸ Field) or `FIELD` command: `Field category [Date & time/Document/Object/Plot/Sheet set/Other]` → field name (e.g., Object property: pick object + property; format options) → OK; fields update on regen/save/plot; shown with a gray background (toggle). `UPDATEFIELD` forces update. Broken references display `----` and a toast.
**T:** FIELD of an object's Area changes when the object is resized and regen occurs.

### 4.6 DIMENSION — common behavior (applies to all DIM tools)
- New dimensions use the **current dimension style** (and its type-specific child style: linear/angular/radial/diameter/ordinate/leader); the measurement is **associative** (linked to object snap points; moving geometry updates the dimension) when `DIMASSOC=2`.
- **Text placement prompt** appears as: `PT dimension line location or [Mtext/Text/Angle/Horizontal/Vertical/Rotated]` (for linear types). **Mtext** opens the editor with `<>` representing the measured value (user can add prefix/suffix, e.g., `2x <>`); **Text** → `STR dimension text <measurement>` (typing `<>` keeps the value); **Angle** → `ANG text angle`.
- Pressing **Enter** at the first prompt switches to *Select object* mode (`PICK(object)` → dimensions that object automatically).
- Dimension text shows the style's precision, units, prefix/suffix, tolerance; fits arrows/text per Fit rules (arrows flipped outside when space is tight).
- **Preview:** live dimension line, arrowheads, and text while moving.
- **Errors:** `E04` zero-length measurement ("Nothing to dimension"); `E05` points not on the same plane for ordinate/angular; `E14` missing dimension style.
- **One undo step** per dimension.

### 4.7 DIMLINEAR — `aq.ann.dimlinear` · `DLI` · Annotate ▸ Dimensions
**P:** 1 `PT first extension line origin or <select object>` → 2 `PT second extension line origin` → 3 `PT dimension line location or [Mtext/Text/Angle/Horizontal/Vertical/Rotated]`. **Select object** (Enter at step 1): `PICK(line/arc/circle/polyline segment)` → step 3.
**O:** `Horizontal`/`Vertical` force orientation (otherwise decided by cursor drift direction); `Rotated` → `ANG dimension line angle`.
**V:** dimension attached to the cursor; extension lines offset from origin per `DIMEXO`.
**T:** points `(0,0)` and `(100,0)`, location `(50,-10)` → text "100.00" (precision per style); moving a point updates text.

### 4.8 DIMALIGNED — `aq.ann.dimaligned` · `DAL`
**P:** like DIMLINEAR but the dimension line is parallel to the two points; options `[Mtext/Text/Angle]`. **T:** `(0,0)-(30,40)` → 50.00.

### 4.9 DIMANGULAR — `aq.ann.dimangular` · `DAN`
**P:** `PICK(arc/circle/line) or <specify vertex>`:
- *Arc:* → `PT dimension arc line location or [Mtext/Text/Angle/Quadrant]` (angle = arc's included angle).
- *Circle:* → `PT second angle endpoint` → location.
- *Two lines:* `PICK second line` → `PT arc location or [Mtext/Text/Angle/Quadrant]`; the quadrant is chosen by the cursor side (**Quadrant** option locks it).
- *Vertex (Enter):* `PT angle vertex` → `PT first endpoint` → `PT second endpoint` → location.
**E:** `E11` lines parallel (no angle).
**T:** perpendicular lines → 90°.

### 4.9b DIMARC — `aq.ann.dimarc`
**P:** `PICK(arc/polyline arc segment)` → `PT arc length dimension location or [Mtext/Text/Angle/Partial/Leader]`. **Partial** → `PT first point` → `PT second point`; **Leader** adds a leader when the arc ≥ 90° (`[None/Leader]`). **T:** arc r=10, 90° → 15.71.

### 4.10 DIMRADIUS / DIMDIAMETER / DIMJOGGED — `aq.ann.dimradius` `DRA` / `DDI` / —
**RADIUS P:** `PICK(arc/circle)` → `PT dimension line location or [Mtext/Text/Angle]` (text prefix `R`). **DIAMETER:** same with prefix `⌀`. Both honor the style's *center mark* option and `Fit` rules for text inside/outside. **JOGGED:** `PICK(arc/circle)` → `PT center override location` → `PT dimension line location or [Mtext/Text/Angle]` → `PT jog location` (jog angle from style, default 45°).
**T:** circle r=5 → `R5.00`; diameter → `⌀10.00`.

### 4.11 DIMORDINATE — `aq.ann.dimordinate` · `DOR`
**P:** `PT feature location` → `PT leader endpoint or [Xdatum/Ydatum/Mtext/Text/Angle]`; if the cursor moves mainly vertically it measures X, horizontally Y (explicit via options). Measured relative to the current UCS origin.
**T:** feature `(25,40)` with Xdatum → text 25.

### 4.12 DIMBASELINE / DIMCONTINUE — `aq.ann.dimbaseline` `DBA` / `DCO`
**P:** operates from the **last linear/angular/ordinate dimension** (or `Select` option → `PICK(dimension)` + `PICK(extension line origin)`): `PT second extension line origin or [Undo/Select] <Select>` → creates the next dimension offset by `DIMDLI` (baseline spacing) or chained end-to-end (continue); REP until Enter.
**E:** `E10` no base dimension.
**T:** baseline from the first extension line produces dimensions 20, 40, 60 stacked.

### 4.13 QDIM (quick dimension) — `aq.ann.qdim`
**P:** `SEL geometry to dimension` → `PT dimension line position or [Continuous/Staggered/Baseline/Ordinate/Radius/Diameter/datumPoint/Edit/seTtings]`. **Edit** lets adding/removing points by picking markers.
**T:** select 5 collinear vertices → continuous dimensions created in one step.

### 4.14 DIM (smart dimension) — `aq.ann.dim` · `DIM`
**P:** hover over an object → live preview of the best dimension type (linear for lines, radius/diameter for arcs/circles, angular for two lines); **click** to accept the type → `PT dimension line location`. Options `[Angular/Baseline/Continue/Ordinate/aligNed/Distribute/Layer/Undo]` appear; `Distribute` → `SEL` the dimensions → `[Equal/Offset]`.
**T:** hover a circle → radius preview; click + move → placed.

### 4.15 DIMSPACE — `aq.ann.dimspace`
**P:** `PICK base dimension` → `SEL dimensions to space` → `DIST spacing value or [Auto] <Auto>` (Auto = 2× text height; 0 aligns the dimension lines).
**T:** spacing 10 → parallel dimension lines 10 apart.

### 4.16 DIMBREAK — `aq.ann.dimbreak`
**P:** `SEL dimension to add/remove break or [Multiple]` → `PICK object to break dimension or [Auto/Manual/Remove] <Auto>`; Manual: `PT first break point` → `PT second break point`. Break size from style. **T:** crossing line creates a gap in extension line.

### 4.17 DIMEDIT / DIMTEDIT — `aq.ann.dimedit`, `aq.ann.dimtedit`
**DIMEDIT:** `[Home/New/Rotate/Oblique] <Home>` → `New` opens text editor then `SEL dimensions`; `Rotate` → `ANG` → `SEL`; `Oblique` → `SEL` → `ANG obliquing angle`; `Home` resets text position. **DIMTEDIT:** `PICK dimension` → `PT new text location or [Left/Right/Center/Home/Angle]`. Also grip editing of the text. **T:** `Angle 45` rotates the text.

### 4.18 DIMSTYLE manager — `aq.ann.dimstyle` · `D` · Annotate ▸ Dimensions
**Dialog behavior:** list of styles with preview; buttons **Set current, New, Modify, Override, Compare**. **New** → `STR name` (E13), `Start with <existing>`, `Use for [All dimensions/Linear/Angular/Radius/Diameter/Ordinate/Leaders and tolerances]`, `Annotative` → opens the **tab dialog** (Lines, Symbols and Arrows, Text, Fit, Primary Units, Alternate Units, Tolerances; see Volume 2 §9.3). The preview panel updates live with each change; **OK** applies to existing dimensions using the style (they regen). **Override** applies temporary changes (shown as `<style overrides>`) until another style is made current or Update is used. **Compare** shows differences between two styles in a table (copyable). **Delete** (not allowed for in-use styles).
**E:** `E13`, `E03` (out-of-range numeric values), `E14` missing text style (auto-fallback to Standard).
**T:** change DIMDEC to 3 → all existing dimensions show 3 decimals; override then set current of another style discards the override.

### 4.19 DIMREASSOC / DIMDISASSOC / DIMENSION UPDATE
**DIMREASSOC:** `SEL dimensions` → for each: highlights the first/second extension line origin with an X → `PT first extension line origin or [Select object]` → … ; **Enter** skips. **DIMDISASSOC:** `SEL dimensions` → association removed. **UPDATE:** `SEL dimensions` → apply the current style.
**T:** reassociating a dimension to a moved point makes it follow.

### 4.20 TOLERANCE (GD&T frame) — `aq.ann.tolerance` · `TOL`
**P:** dialog: **Sym** (select the geometric characteristic symbol from the grid), **Tolerance 1** (diameter toggle, value, material condition M/L/S), **Tolerance 2**, **Datums 1–3** (letter + material condition), **Height**, **Projected tolerance zone**, **Datum identifier** → OK → `PT location of feature control frame` (frame attached to cursor). Frame can attach to a leader via `QLEADER`/MLEADER tolerance content.
**E:** `E03` value format; datum letters A–Z.
**T:** position tolerance ⌀0.1 M, datum A → frame cells correct.

### 4.21 CENTERMARK / CENTERLINE — `aq.ann.centermark`
**CENTERMARK P:** `PICK(circle/arc)` (REP). **CENTERLINE:** `PICK first line` → `PICK second line` → creates a line midway with linetype Center (extends by `CENTEREXE`). Marks are associative.
**T:** centermark follows circle moves.

### 4.22 MLEADER — `aq.ann.mleader` · `MLD` · Annotate ▸ Leaders
**P:** `PT leader arrowhead location or [leader Landing first/Content first/Options]` → (content-first default) `PT leader landing location` → opens the text editor (or block attribute prompts) → commit with click outside/Ctrl+Enter.
**O:** `Options` → `[Leader type/leader lAnding/Content type/Maxpoints/First angle/Second angle/eXit]`. Styles: type (straight/spline/none), landing, content type (MText/Block/None).
**V:** leader line with arrowhead, landing, text box.
**E:** `E14` style/block missing.
**T:** leader with text "A" → arrow at the picked point; moving the text grip keeps the arrow.

### 4.23 MLEADEREDIT (add/remove) / ALIGN / COLLECT — `aq.ann.mleaderedit`
**Add:** `PICK(mleader)` → `PT arrowhead location` (REP). **Remove:** `PICK(mleader)` → `PICK leader line to remove`. **ALIGN:** `SEL mleaders` → `PICK mleader to align to` → `PT direction` (or `[Distribute/make segments Parallel/Specify spacing/Use current spacing]`). **COLLECT:** `SEL mleaders (block content)` → `PT collection location or [Vertical/Horizontal/Wrap]`.
**T:** align 3 leaders to a horizontal line → landings colinear.

### 4.24 MLEADERSTYLE manager — `aq.ann.mleaderstyle`
**Dialog:** list + preview; New/Modify/Delete/Set current; tabs Leader Format, Leader Structure, Content (see Volume 2 §9.4). Live preview. **E:** `E13`, `E14`.

### 4.25 TABLE editing — `aq.ann.tableedit`
**Behavior:** click inside a cell → contextual **Table Cell** tab: alignment, borders, locking, data format, insert (block/field/formula), merge/unmerge, match cell, link data. **Grips:** column width (drag; with Ctrl affects table size), row height, table move, break-table grip. **Keys:** Tab/Shift+Tab move across; Arrow keys move; Enter edits; Delete clears content; Ctrl+drag selects range. **Formulas:** `=Sum(A1:A5)`, `=Average()`, `=Count()`, `=A1+B1`; errors show `#ERR` with tooltip; cell references update on row/column insert.
**Row/column insert:** right-click menu `Insert row above/below`, `Insert column left/right`, `Delete rows/columns`, `Resize`, `Size row equally`.
**Export:** `TABLEEXPORT` → `FILE` CSV. **Data link:** `DATALINK` creates XLSX/CSV link; update `[Download/Upload]`.
**T:** formula Sum of 5 cells equals independent sum; inserting a row preserves ranges.

### 4.26 TABLESTYLE manager — `aq.ann.tablestyle`
**Dialog:** New/Modify/Delete/Set current; cell styles (Data/Header/Title) with tabs General (fill, alignment, format, type, margins) / Text / Borders; **table direction** [Down/Up]. Live preview. **E:** `E13`.

### 4.27 Annotative scaling tools — `aq.ann.annoscale` · Annotate ▸ Annotation Scaling
- **Annotation scale list (status bar):** choose current scale (e.g., 1:50). New annotative objects store the current scale; existing ones unchanged.
- **ADDSELECTED:** `PICK source object` → creates a new object with the same properties/annotative setting.
- **OBJECTSCALE:** `SEL annotative objects` → dialog Add/Delete scale representations.
- **ANNOUPDATE / SYNC:** update positions of scale representations; **Annotation visibility** toggle shows all or only current-scale representations; **Auto-scale** adds the current scale automatically to annotative objects when the scale changes.
- **SCALELISTEDIT:** list with Add (`STR name`, paper units, drawing units — paper:drawing ratio > 0, `E02`), Edit, Delete (not allowed if in use), Reset, Move up/down.
**T:** annotative text at 1:50 appears 50× model size relative to paper units; switching to 1:100 shows the 1:100 representation.

### 4.28 DIMENSION style families & overrides (interaction notes)
- Select a dimension → Properties palette shows its overridden properties; "Dimension style: Standard (overridden)" when overrides exist.
- **Dimension text editing in place:** double-click the dimension text → editor; `<>` token retains the measurement; delete `<>` to override the value (a notice "Text overridden").
- **Arrow flip:** click the arrow grip menu → "Flip arrow". **Text move:** click text grip → Move with leader / Move text only / Move text and dimension line.

---

## 5. INQUIRY TOOLS

### 5.1 DIST (distance) — `aq.inq.dist` · `DI` · Home ▸ Utilities ▸ Measure
**P:** `PT first point or [Multiple points]` → `PT second point`. Result in the command line: `Distance = d, Angle in XY plane = a, Angle from XY plane = b, Delta X = dx, Delta Y = dy, Delta Z = dz`. Result is also copied to the *last value* register (usable as `'cal`).
**O:** `Multiple points` → continues adding points; `[Distance/Mode/Undo/Total]`; shows the running total.
**V:** a temporary measuring line with the distance label.
**T:** `(0,0)` to `(3,4)` → 5; Multiple with 3 points sums correctly.

### 5.2 AREA — `aq.inq.area` · `AA`
**P:** `PT first corner point or [Object/Add area/Subtract area]` → `PT next corner or <Total>` (loop; Enter closes the polygon). **Object:** `PICK(circle/ellipse/polyline/spline/region/solid face)` → area + perimeter (circumference). **Add/Subtract mode:** accumulate areas with `Add/Subtract` then pick objects; the running total is displayed.
**E:** `E04` fewer than 3 points; open polylines are closed virtually (notice).
**T:** square 10×10 → 100, perimeter 40; subtract a circle r=2 → 100 − 12.566.

### 5.3 VOLUME / MASSPROP — `aq.inq.volume`, `aq.inq.massprop`
**VOLUME:** `[Object/Add/Subtract]` → `PICK(3D solid/region)`; result in model units³. **MASSPROP:** `SEL solids/regions` → shows mass, volume, bounding box, centroid, moments & products of inertia, principal moments/axes, radii of gyration → `Write analysis to a file? [Yes/No]`. Material density from the assigned material (if none: `E14` "No density; mass shown as unit density").
**T:** box 10×10×10 → volume 1000; centroid `(5,5,5)`.

### 5.4 LIST / ID / RADIUS / ANGLE / MEASUREGEOM
**LIST:** `SEL` → text window with handle, type, layer, space, color, linetype, geometry (coordinates), area/length, etc. **ID:** `PT point` → `X= Y= Z=` (also sets last point `@`). **MEASUREGEOM:** `[Distance/Radius/Angle/Area/Volume/Quick/Mode/eXit] <Distance>` with live hover (QUICK mode shows dimensions of the object/gap under the cursor).
**T:** ID of a snapped endpoint gives full-precision coordinates.

### 5.5 QUICKCALC — `aq.inq.quickcalc` · `QC`
**Behavior:** palette with Number pad, Scientific, Units conversion (length/area/volume/angle), Variables (user-defined, e.g., `A=2*pi*r`). **Buttons:** *Get coordinates*, *Distance between 2 points*, *Angle*, *Intersection*. Paste result to the command line with *Apply* (when a prompt is active). History list. **E:** `E17` invalid expression.
**T:** `3 ft + 6 in` in metric → 0.9906 m.

### 5.6 STATUS / TIME / COMPARE
**STATUS:** shows drawing statistics (objects count, limits, units, current layer/color/linetype, snap/grid, memory). **TIME:** created, last updated, total editing time, elapsed timer (`Display/ON/OFF/Reset`). **DRAWINGCOMPARE:** `FILE other drawing` → compares; added items highlighted green, removed red, modified yellow; toggle display, `Create snapshot`, `Export to PDF`. **T:** compare identical files → 0 differences.

---

## 6. LAYER & PROPERTY TOOLS

### 6.1 LAYER (Layer Properties Manager) — `aq.lay.manager` · `LA` · Home ▸ Layers
**Behavior:** a dockable palette with tree filters (left) and list (right).
- **New layer** (button / Alt+N): inserts a row named `Layer1` (next free number) selected with the name in edit mode; the new layer **inherits the properties of the selected layer** (or of layer 0 if none): color, linetype, lineweight, transparency, plot style, plot flag. Type a name + Enter to commit; Esc keeps the default name. Invalid characters (`< > / \ " : ; ? * | , = '`) or duplicate (case-insensitive) → `E13`, the name stays in edit mode with an inline red message.
- **New layer VP frozen** (in all viewports): same, with VP Freeze set for existing viewports.
- **Color:** click the color swatch → **Select Color** dialog: tabs *Index Color* (255 swatches + ByLayer/ByBlock hidden for layers), *True Color* (RGB or HSL sliders + hex), *Color Books*. **OK** applies; **Cancel** discards. The new color is shown in the swatch immediately and in the preview of objects on that layer.
- **Linetype:** click linetype cell → **Select Linetype** dialog (loaded list; `Load…` opens file picker for `.lin`); **Lineweight:** dropdown list (0.00–2.11 mm, Default); **Transparency:** slider 0–90 + numeric; **Plot style** (named plot styles only), **Plot** toggle (printer icon), **Description** (inline text).
- **Status toggles in columns:** On/Off (bulb), Freeze/Thaw (sun/snowflake), Lock (padlock). Current layer cannot be frozen → `E13` message "Cannot freeze the current layer". Layer 0 cannot be deleted/renamed. Layers with objects cannot be deleted → `E13` with option "Merge/Reassign".
- **Multi-select:** Ctrl/Shift+click; edits apply to all selected.
- **Set current:** double-click the status icon/name or the button.
- **Filters:** *Property filter* (rules by name wildcard, color, status, etc.), *Group filter* (drag layers into), invert, "Show filters in layer list", search box with live filter.
- **Delete:** button; confirmation if objects exist (offer to merge).
- **Layer states:** **Layer States Manager**: New/Restore/Edit/Rename/Delete/Import/Export; checkboxes for properties to restore; "Turn off layers not found in layer state"; restore applies instantly.
- **Settings:** `New layer notification` (evaluate), dialog for isolate fade/lock fade, **Viewport overrides** columns (VP Color/Linetype/Lineweight/Transparency) shown when a layout viewport is active.
**V:** live preview in the viewport as changes are made (apply-on-change by default; optional *Apply* button).
**U:** each property change = one undo step.
**T:** New layer → `Layer1` appears with inherited properties; set color RGB `255,0,0` → objects ByLayer on it turn red; duplicate name `Layer1` shows error; freezing current layer blocked.

### 6.2 Layer commands — quick tools (Home ▸ Layers)
- **LAYMCUR** (Make object's layer current): `PICK object` → layer becomes current. **LAYPREV:** restores the previous layer settings (up to 10). **LAYMATCH:** `SEL objects to change` → `PICK object on destination layer` (REP). **LAYISO:** `SEL objects on layers to isolate` → other layers fade/lock/off/freeze per settings (`Settings [Off/Lock and fade] <Lock>`); **LAYUNISO** restores. **LAYFRZ / LAYOFF / LAYLCK / LAYULK:** `PICK object on layer to freeze/off/lock/unlock` (REP). **LAYMRG:** `PICK object on layer to merge` → `PICK object on target layer` → confirmation → source layer removed (objects moved). **LAYDEL:** `PICK object on layer to delete` → confirm (deletes layer *and its objects*; warning shows counts). **LAYWALK:** dialog listing layers; selecting highlights objects on that layer only; `Restore on exit`.
**E:** `E08` locked destination; `E13` current layer cannot be frozen/deleted.
**T:** LAYISO on one object hides/locks all other layers; LAYUNISO restores exactly.

### 6.3 LAYER TRANSLATOR — `aq.lay.translator`
**Behavior:** dialog: left list = layers in the drawing, right list = standard layers (load from `.dwg`/standards file via `Load…`). **Map** (selected → selected), **Map same** (by name), **Edit/Remove mapping**, **Settings** (force object color/linetype/lineweight to ByLayer, translate linetype scales), **Translate** → report. Unmapped layers stay unchanged. **E:** `E14` standard file unreadable. **T:** mapping `WALL` → `A-WALL` renames/migrates objects.

### 6.4 Color / Linetype / Lineweight / Transparency / Plot style (ribbon dropdowns) — `aq.prop.*`
**Behavior:** dropdowns in Home ▸ Properties set the **current object property** for new objects (ByLayer default). **Color:** swatch list + `More Colors…` (Select Color dialog). **Linetype:** list + `Other…` (Linetype Manager: Load/Delete/Current/Show details; `Global scale factor`, `Current object scale`, `Use paper space units`). **Lineweight:** list + settings dialog (units mm/in, default, display scale slider, adjust display). **Transparency:** slider/number 0–90 with ByLayer/ByBlock. **With objects selected,** choosing a value changes the selection (one undo step). **E:** `E14` linetype missing. **T:** select object, set color Red → object red and its color property = Red (not ByLayer).

### 6.5 LTSCALE — `aq.prop.ltscale` · `LTS`
**P:** `NUM new linetype scale factor <last>` (>0, `E02`) → regen. Per-object `CELTSCALE` available in the Properties palette. **T:** doubling factor doubles dash lengths.

---

## 7. BLOCKS, ATTRIBUTES, XREFS, UNDERLAYS, CONTENT

### 7.1 BLOCK (create) — `aq.blk.create` · `B` · Home ▸ Block
**Behavior:** dialog: **Name** (`E13` for invalid/duplicate with *Redefine?* prompt), **Base point** (Specify on-screen: `PT`, or pick-point button; X/Y/Z fields), **Objects** (`Select objects` button → `SEL`; radio: Retain / Convert to block / Delete; shows count + preview), **Behavior** (Annotative, Match orientation to layout, Scale uniformly, Allow exploding), **Settings** (Block unit, Hyperlink), Description, **Open in block editor**. **OK** creates the definition.
**E:** `E06` no objects; `E13` name.
**T:** create block "BOLT" from 3 objects with base `(0,0)`; Delete option removes originals.

### 7.2 INSERT — `aq.blk.insert` · `I` · Home ▸ Block / Insert
**Behavior:** the **Blocks palette** (Current drawing / Recent / Libraries tabs), with a search box; click a block → attached to the cursor → `PT insertion point or [Basepoint/Scale/Rotate/…]`. **Options:** `Scale` (`NUM`/`PT` — X/Y/Z), `Rotate` (`ANG`), `Basepoint`, `Preview rotation`. Palette options: *Insertion point/Scale/Rotation – Specify on-screen*, *Repeat placement*, *Explode*. If the block has attributes: after placement, prompts for each attribute value (or the **Edit Attributes** dialog if `ATTDIA=1`). Block with differing insertion units is auto-scaled with a notice (`INSUNITS`).
**E:** `E14` block missing; `E02` scale 0.
**T:** insert BLOCK at `10,10` scale 2 → block reference with scale 2; attribute prompts appear.

### 7.3 WBLOCK — `aq.blk.wblock` · `W`
**Dialog:** Source (Block / Entire drawing / Objects), Base point, Objects, Destination (file name & path, insert units) → OK writes a DWG-like drawing file. **E:** `E13` invalid file name; overwrite confirmation.

### 7.4 BEDIT (Block Editor) and dynamic blocks — `aq.blk.bedit` · `BE`
**Behavior:** `STR block name to edit` dialog → opens the block in the **Block Editor** contextual tab with **Authoring palettes** (Parameters, Actions, Parameter sets, Constraints) and a gray editor canvas. **Parameters** are placed with `PT` prompts (e.g., Linear: start, end, label position); each shows an alert icon until an **Action** is associated; **Actions** prompt: `SEL parameter` → `PT/SEL objects to include in the action`. **Visibility states** manager (New, Rename, Delete, Set current). **Test Block** opens a temporary test window. **Save Block / Save As / Close Block Editor** (prompts to save changes). **E:** `E13` parameter name duplicates; warning list for parameters without actions. **T:** a Linear parameter with Stretch action stretches the block when its grip is dragged.

### 7.5 ATTDEF / ATTEDIT / EATTEDIT / BATTMAN / ATTSYNC — attributes
**ATTDEF dialog:** Mode (Invisible, Constant, Verify, Preset, Lock position, Multiple lines), Attribute (**Tag** — no spaces → `E13`, **Prompt**, **Default**), Insertion point (`PT`), Text settings (justification, style, annotative, height, rotation, boundary width). **ATTEDIT:** `PICK block with attributes` → dialog for values (or the **Enhanced Attribute Editor** with Attribute / Text Options / Properties tabs, *Select block* button, *Apply*). **BATTMAN (Block Attribute Manager):** list of attributes for a block; *Move up/down*, *Edit* (same tabs), *Remove*, *Sync* (updates all instances). **ATTSYNC:** `[?/Name/Select] <Select>` → `PICK block`. **T:** ATTDEF tag `PART_NO` creates a definition; inserting prompts for PART_NO.

### 7.6 XREF and references — `aq.ref.*` · `XR`
**External References palette:** list/tree of references with status (Loaded, Unloaded, Not found, Unreferenced), **Attach** (DWG/DXF/Image/PDF/DGN/Point cloud), Refresh, details panel (name, status, size, type, date, saved path, found at). **Attach Xref dialog:** Name/Browse, Reference type (**Attachment/Overlay**), Insertion point/Scale/Rotation (Specify on-screen), **Path type** (Full/Relative/No path), Locate using Geographic data. After OK: `PT insertion point` if on-screen. **Context actions:** Open, Attach, Unload, Reload, Detach, Bind (`Bind`/`Insert` types → names `xref$0$name` vs `name`), Path (repair via `Browse`), **XCLIP** (`SEL xref` → `[ON/OFF/Clipdepth/Delete/generate Polyline/New boundary]` → `New boundary` → `[Select polyline/Polygonal/Rectangular/Invert clip]` → boundary), **XOPEN**, **REFEDIT** (`PICK reference` → dialog: choose nested objects → *Add to/Remove from working set* → edit → **Save/Discard** with confirmation), **fade** slider. Missing reference → balloon notification with *Edit path* link.
**E:** `E14` not found; `E15` editing locked xref geometry directly.
**T:** attach a file relative path; moving the file shows "Not found"; XCLIP rectangular shows only inside boundary.

### 7.7 Image / PDF / SVG underlays and IMAGEATTACH
**Attach:** `FILE` → dialog: Insertion point (on-screen), Scale (on-screen), Rotation → `PT insertion point` → `DIST scale factor or [Unit]`. **Image adjust:** `PICK image` → Brightness/Contrast/Fade sliders. **IMAGECLIP:** `PICK image` → `[ON/OFF/Delete/New boundary]`. **PDF underlay:** page selector, layer toggles (`UNDERLAYLAYERS`), snapping to PDF geometry (`PDFOSNAP`). **PDFIMPORT:** dialog (Page, Import options: vector geometry, TrueType text, raster images; layers), → `PT insertion point` → geometry created on new layers. **E:** `E14` file missing; `E17` unsupported PDF. **T:** attach PNG with scale 0.5 → half-size image.

### 7.7b Content palettes — Tool Palettes / Content browser / Design Center
**Tool Palettes:** dockable palette groups; **click a tool** → starts its command or block insertion; **drag a tool** into the drawing; **Ctrl+C a tool** copies; **right-click** menu: *Properties* (override scale/layer/rotation), *Cut/Copy/Paste*, *Delete*, *Add separator/text*; drag objects from the drawing **onto the palette** to create a tool (block/hatch/dimension style). **Content browser (Design Center equivalent):** tree (Folders / Open Drawings / History); *right-click content* → *Insert as block / Attach as xref / Copy / Add to palette*. Drag blocks/layers/styles/layouts between drawings. **T:** drag a block onto a palette creates a tool that inserts that block.

### 7.8 Data extraction / Data link / Hyperlinks
**DATAEXTRACTION wizard:** (1) Create/edit template, (2) Define data source (current drawing/selected/folders), (3) Select objects & properties (filter by type, display names), (4) Refine data (columns order, sort, link external data, **formulas** columns, totals), (5) Output (table in drawing or external CSV/XLSX), (6) Table style, (7) Finish. **DATALINK:** `[Create new Excel data link/…]` → name → file → sheet/range → *Link options* → table. **HYPERLINK:** `SEL` → dialog (URL, file, view, email, place in this drawing) → objects show a link cursor with Ctrl+click. **T:** extract block counts → table totals match.

---

## 8. VIEW, NAVIGATION, DISPLAY & UCS TOOLS

### 8.1 ZOOM — `aq.view.zoom` · `Z` · Navigation bar / Home ▸ View (transparent `'`)
**P:** `PT corner of window, or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>`. **Real time:** Enter → cursor becomes a magnifier; drag up/down; Esc/Enter exits. **Window:** two corners. **All:** limits or extents (the larger). **Extents:** all visible objects. **Center:** `PT center` → `DIST magnification or height`. **Dynamic:** view box on-screen; click toggles pan/zoom, Enter confirms. **Previous:** pops the view stack (≥10). **Scale:** `NUM nX or nXP` (`2x` = relative to the current view, `1/2xp` = relative to paper space). **Object:** `SEL`.
**V:** smooth transition (if enabled); Wheel zooms at the cursor.
**T:** Extents on objects spanning `0..100` makes all visible with a 5% margin.

### 8.2 PAN — `aq.view.pan` · `P`
**P:** real-time: click and drag (hand cursor); right-click → exit, zoom, 3D orbit, zoom window, zoom extents. `-PAN`: `PT base point` → `PT second point`. Middle-drag pans without the command.

### 8.3 ORBIT / 3DORBIT / CAMERA / WALK / FLY — `aq.view.orbit` (3D)
**Constrained orbit:** drag = rotate about the target (vertical stays up). **Free orbit:** arcball with a circle; dragging outside rotates in-plane. **Continuous:** drag and release to spin until click. Right-click menu: *Parallel/Perspective/Reset view/Preset views*. **Shift+middle-drag** orbits at any time. **WALK/FLY:** WASD/arrow keys move, mouse looks, Shift speeds up, Esc exits; **Walk settings** palette (step size, steps/sec). **CAMERA:** `PT camera location` → `PT target location` → `[?/Name/LOcation/Height/Target/LEns/Clipping/View/eXit]`; creates a camera object (glyph). **E:** `E04` camera = target.
**T:** Orbit rotates 90° around Z after dragging a known distance (calibrated sensitivity).

### 8.4 View manager / named views / presets — `aq.view.named` · `V`
**Dialog:** tree (Current / Model Views / Layout Views / Preset Views); **New** → `STR name`, category, boundary (Current display / Define window), settings (save layer snapshot, UCS, live section, visual style, background), **Update layers**, **Edit boundaries**, **Set current**, **Delete**. **Presets:** Top, Bottom, Left, Right, Front, Back, SW/SE/NE/NW iso. **ViewCube** click on a face/edge/corner sets the view; dragging orbits; the home icon returns to the home view; **context menu:** parallel/perspective, set current view as home, orient to a view; compass ring rotates the WCS orientation; UCS dropdown selects the UCS. **T:** saved view restores camera and layers exactly.

### 8.5 VPORTS (model viewports) — `aq.view.vports`
**Dialog:** New Viewports (standard: single, 2 vertical/horizontal, 3 (6 variants), 4 equal, 4 left/right…), **Setup [2D/3D]**, per-viewport **View** and **Visual style**; Named Viewports tab. **Behavior:** click a viewport to make it active (yellow/bright border); each has its own view/UCS/visual style/snap-grid; **Join** `PICK dominant viewport` → `PICK viewport to join`; drag boundaries to resize. **T:** 4 viewports show Top/Front/Right/Iso.

### 8.6 UCS tools — `aq.view.ucs` · `UCS`
**P:** `[Face/NAmed/OBject/Previous/Restore/Save/Delete/World/X/Y/Z/ZAxis/3point] <World>` or **Origin**: `PT new origin point` → `[X-axis point]` → `[XY plane point]`. **3point:** origin, +X, +Y. **Object:** `PICK object` (aligns to curve plane at its start). **Face:** `PICK face` → `[Next/Xflip/Yflip/Accept]`. **X/Y/Z:** `ANG rotation about the axis <90>`. **ZAxis:** `PT origin` → `PT point on positive Z axis`. **Move:** `[Move/orthoGraphic/Apply]`. **UCS icon** displays at origin or corner; click grips to move/rotate. **UCS manager** dialog: Named UCS list, Orthographic UCS (Top/Bottom/Front/Back/Left/Right with depth), Settings (icon, UCS per viewport). **Dynamic UCS (F6):** during commands hovering a 3D face aligns the temporary UCS to it; shows cyan alignment. **T:** 3-point UCS yields orthonormal axes (|det−1|<1e-12).

### 8.7 Visual styles & display toggles — `aq.view.visualstyle`
**Controls:** viewport label `[−][Top][2D Wireframe]` menu; **Visual Styles Manager** palette (sample images + Face/Lighting/Environment/Edge settings with live preview in the sample + `Apply to current viewport`); **GRID (F7)**: `[ON/OFF/Snap/Major/aDaptive/Limits/Follow/Aspect]` with spacing; **SNAP (F9)**: `[ON/OFF/Aspect/Legacy/Rotate/Style/Type]`; **ORTHO (F8)**; **POLAR (F10)** with angle list; **OTRACK (F11)**; **DYNMODE (F12)**; **LWDISPLAY**, **TRANSPARENCYDISPLAY**; **Clean screen (Ctrl+0)** hides ribbon/palettes (toggle). **REGEN/REGENALL/REDRAW** commands (no prompts). **T:** toggling each F-key flips the status-bar button state and system variable.

### 8.8 Materials / Lighting / Render — `aq.view.render`
**Render:** presets (Draft, Low, Medium, High, Presentation), **Render window** (progress, cancel, save PNG/JPG/TIF, zoom), region render (`PT corner`+`PT corner`). **Materials browser/editor:** library list, assign by drag to object or `SEL`, editor fields (color/texture, reflectivity, roughness, transparency, bump, emissive, UV mapping widgets); **Lights:** point/spot/distant/web with `PT` placement prompts and a properties panel; **Sun & sky:** date/time/location; **Background**; **Exposure**. **E:** `E14` texture file missing → fallback color. **T:** assigned material appears in Realistic style.

---

## 9. PARAMETRIC / CONSTRAINT TOOLS

### 9.1 Geometric constraints — `aq.con.*` · Parametric ▸ Geometric
**Common behavior:** each tool prompts `PICK first object/point` → `PICK second object/point` (where needed); `Auto-constrain` applies sensible constraints to selected geometry within tolerance. Constraint icons (bar) appear next to objects; hover shows the related objects highlighted; the **Show/Hide** toggles; delete via right-click on icon. **Prompts:**
- **Coincident:** `PT/PICK first point` → `PICK second point or [Object/Autoconstrain] <Object>` (object = point on curve).
- **Collinear:** `PICK line` → `PICK line`. **Parallel / Perpendicular / Equal / Concentric / Tangent / Smooth:** `PICK object 1` → `PICK object 2` (Smooth: G2 between spline/line/arc). **Horizontal/Vertical:** `PICK object or [2Points]`. **Fix:** `PICK object or point`. **Symmetric:** `PICK first` → `PICK second` → `PICK symmetry line`.
- **Solver feedback:** statuses *fully constrained* (green), *under-constrained* (blue with DOF count), *over-constrained* (red, listing conflicts); when a new constraint would conflict → `E11` "Over-constrained; remove or relax {constraint}" and the constraint is **not** applied (or `[Apply as reference]` for dimensional ones).
- **Drag-solve:** dragging constrained geometry solves in real time (<16 ms).
**T:** apply Horizontal to a slanted line → becomes horizontal; adding a conflicting Vertical → `E11`.

### 9.2 Dimensional constraints — `aq.con.dim*` · Parametric ▸ Dimensional
**Prompts:** like dimensions: `PICK first constraint point/object` → `PICK second` → `PT dimension line location` → text field opens in-place (`name = value`, accepts expressions and parameter names) → Enter. **Types:** Linear/Aligned/Horizontal/Vertical, Angular, Radial, Diameter; **Convert** (annotational ↔ dimensional): `SEL` → converts dimensions to constraints. **Reference (driven) dimensions** in parentheses `(dim)` are read-only. Editing a value (double-click) re-solves; failure → `E11`/`E12` and the old value is restored.
**Parameters Manager palette:** table of `Name | Expression | Value`; add user parameters (`+`), reorder, filter, groups; expressions with units (`2*pi*r`); circular reference → `E11`. **T:** changing `width` from 100 to 120 re-solves all dependent geometry.

---

## 10. FILE, SETTINGS, CUSTOMIZATION, OUTPUT TOOLS

### 10.1 NEW / OPEN / SAVE / SAVEAS / CLOSE — `aq.file.*`
**NEW:** dialog → **template list** (metric/imperial/architectural/civil/piping…) with preview → Open. **OPEN:** file dialog (preview, filters, open read-only, partial open); drawing opens in a new tab; if an unresolved reference exists → *Reference notification*. **SAVE (Ctrl+S):** if unnamed → Save As; writes via temp file + atomic rename; shows "Saved" in status bar. **SAVEAS:** format list (native current/older versions, DXF versions, Template, Standards), `Options` (security/encryption, thumbnail); `E13` invalid name; overwrite confirmation. **CLOSE/CLOSEALL:** for modified drawings: `Save changes? [Save/Don't save/Cancel]`. **Recover:** on start after crash → Recovery Manager lists autosaved files (preview, date, open). **E:** `E14` unreadable file → "Open anyway after repair?". **T:** save → close → open yields identical document hash.

### 10.2 UNITS — `aq.set.units` · `UN`
**Dialog:** Length (Type, Precision), Angle (Type, Precision, *Clockwise*), Insertion scale (units for blocks/content), Sample output (live), Lighting units, **Direction…** (Base angle: East/North/West/South/Other + angle/pick). **OK** applies (display only; geometry unchanged). **E:** none; **T:** switching to Architectural shows `1'-6"` for 18 in.

### 10.3 OPTIONS dialog — `aq.set.options` · `OP`
**Behavior:** tabs as in Volume 2 §12.2 (Files, Display, Open and Save, Plot and Publish, System, User Preferences, Drafting, 3D Modeling, Selection, Profiles). **OK** applies and closes; **Apply** applies; **Cancel** discards; **Reset** per tab (confirmation); search box finds a setting and highlights it. Controls that need a restart show a badge. Invalid path → red outline + `E14`. **Colors** button opens the *Drawing Window Colors* dialog (context → interface element → color, with preview). **T:** change crosshair size → applied immediately after OK; persisted after restart.

### 10.4 DSETTINGS (Drafting Settings) — `aq.set.dsettings` · `DS`
**Tabs:** Snap and Grid / Polar Tracking / Object Snap / 3D Object Snap / Dynamic Input / Quick Properties / Selection Cycling. **Object Snap tab:** checkbox per snap with marker preview; *Select All / Clear All*; **Options** button → AutoSnap settings. Live toggles are mirrored in the status bar. **T:** unchecking *Endpoint* disables the endpoint snap immediately.

### 10.5 Selection settings — `aq.set.selection`
Pickbox size slider with preview; grip size; Selection preview (when command active / not active, visual effects); window/crossing colors and opacity; *Allow press-and-drag*, *Implied windowing*, *Object grouping*, *Associative hatch*; object limit for Properties palette. **T:** pickbox slider changes hit radius.

### 10.6 PLOT / PAGESETUP / Layout tools — `aq.out.*`
**Layout tabs:** click a tab → layout view; right-click: *New layout, From template, Delete, Rename, Move or copy, Select all layouts, Page setup manager, Plot*. **PAGESETUP manager:** list with Set current/New/Modify/Import; **Page setup dialog:** Printer/plotter (name, Properties), Paper size, Number of copies, Plot area (Display/Extents/Layout/View/Window — Window → `PT corner` → `PT corner`), Plot offset (Center the plot), Plot scale (Fit to paper, scale dropdown, custom `mm = units`, Scale lineweights), Plot style table (+ Edit), Shaded viewport options, Plot options (lineweights, transparency, plot styles, paperspace last, hide paperspace objects, plot stamp, save changes), Orientation (Portrait/Landscape/Upside-down) — all fields with live paper preview thumbnail.
**PLOT (Ctrl+P):** same dialog + **Preview** (zoom/pan; right-click Exit/Plot) + **Apply to layout** + **Plot** (progress, cancel). **Batch/PUBLISH:** list of sheets (add/remove/reorder/rename), publish to (PDF multi-sheet/separate/plotter), options (include layer info, metadata, stamp), **Publish** → progress with log; errors listed per sheet. **E:** `E14` printer driver missing → fallback to PDF with notice; `E03` scale invalid. **T:** plot of a 100 mm line at 1:50 → 2 mm ± 0.01 on PDF.

### 10.7 MVIEW / VPCLIP / MSPACE / PSPACE — layout viewports
**MVIEW P:** `PT corner of viewport or [ON/OFF/Fit/Shadeplot/Lock/Object/Polygonal/Restore/LAyer/2/3/4] <Fit>` → `PT opposite corner`. **Object:** `PICK closed object`. **Polygonal:** points. **Lock:** `[ON/OFF]` → `SEL viewports` (prevents scale/pan changes). **Behavior:** double-click inside a viewport → model space (MSPACE) inside it; double-click outside → paper space. **Scale:** select viewport → Properties palette *Standard scale* dropdown or status-bar viewport scale; **Display locked** = Yes prevents changes. **Viewport maximize** (`VPMAX/VPMIN`). **VPCLIP:** `PICK viewport` → `[Delete/Select object/Polygonal]`. **Layer VP freeze:** via layer palette. **E:** `E15` locked viewport edits; `E03` scale invalid. **T:** viewport scale 1:50 with display lock holds scale during zoom inside.

### 10.8 SHEETSET — `aq.out.sheetset`
**Sheet Set Manager palette:** tabs *Sheet List, Sheet Views, Model Views*; **New sheet set** wizard (Example/Existing drawings → name, storage, Template for new sheets, Sheet creation, Subset structure); right-click: *New sheet*, *Import layout as sheet*, *Publish*, *eTransmit*, *Archive*, *Resave all*, *Sheet set properties* (custom properties/fields); drag a **view** onto a sheet → places viewport/callout. **Sheet list table** auto-generated from the set with *Update*. **T:** adding a sheet updates the list table.

### 10.9 CUI / alias editor / script / macro — `aq.cust.*`
**CUI:** tree (Workspaces, Ribbon, Quick Access, Menus, Toolbars, Keyboard shortcuts, Double-click actions, Mouse buttons, Partial files); **drag a command** from the Command List into a panel; **Properties pane** edits name, description, macro, images, tooltips; *Apply* reloads live; *Transfer* tab copies between files; Search box; invalid macro syntax → red + `E17`. **Alias editor:** table (Alias | Command), Add/Delete/Import; conflicts flagged. **SCRIPT:** `FILE .scr` → runs; errors stop with line number. **RECORDMACRO/PLAYMACRO:** recorder panel (record/pause/stop), inputs captured, edit steps, set pauses for user input. **T:** adding a custom button runs its macro.

### 10.10 Workspace tools
**Status bar workspace switcher:** list (Drafting & Annotation, 3D Modeling, Basics, Piping, Classic), `Save current as…` (`STR name`), `Workspace settings` (menu displayed, automatically save changes). **E:** `E13` duplicate name. **T:** switching workspaces restores ribbon tab + palette layout.

### 10.11 PURGE / AUDIT / RECOVER — `aq.file.purge`, `audit`, `recover`
**PURGE dialog:** tree of purgable items (blocks, layers, linetypes, styles, plot styles, materials, multileader styles, zero-length geometry, empty text) with checkboxes; *Preview*, **Purge selected/Purge all**, *Nested items* toggle; unused-count. **AUDIT:** `Fix any errors detected? [Yes/No] <No>` → report. **RECOVER:** `FILE` → repairs → report. **T:** purge removes unused layer; in-use layer stays.

### 10.12 eTransmit / Archive / Export / Import — `aq.file.etransmit` etc.
**eTransmit:** dialog: *Files tree/table* (drawing + references, fonts, plot styles), transmittal setup (type: zip/self-extracting/folder, path format, include fonts/plot styles, notes), **Create** → report. **EXPORT/IMPORT:** file dialog by format with *Options* (DXF version, STEP schema, STL binary/ASCII+tolerance, PDF layers/vector quality); import shows **mapping report**. **E:** `E14` missing refs listed; `E19` unlicensed format. **T:** eTransmit zip contains the DWG and all xrefs.

---

## 11. 3D MODELING TOOLS

> Common 3D rules: all operations are **atomic** (kernel failure → `E16`, model unchanged). Tools show a **live preview** (tessellated, translucent) updated during parameter changes; if a preview cannot be computed, a bounding-box ghost plus "Preview unavailable" appears and the command still completes on Enter. **History-based** features go on the feature tree; **direct** edits are history-free (tagged as "Direct edit" nodes). Dragging a **grip arrow** in the viewport changes the main dimension (distance/angle) with a dynamic dimension field.

### 11.1 Primitives — `aq.3d.box` `cylinder` `cone` `sphere` `pyramid` `wedge` `torus` `polysolid`
**BOX P:** `PT first corner or [Center]` → `PT other corner or [Cube/Length]` → `DIST height`. *Cube:* `DIST edge`. *Length:* `DIST length` → `DIST width` → `DIST height`.
**CYLINDER P:** `PT center of base or [3P/2P/Ttr/Elliptical]` → `DIST radius or [Diameter]` → `DIST height or [2Point/Axis endpoint]`.
**CONE P:** like cylinder + `DIST height or [2Point/Axis endpoint/Top radius]` (top radius > 0 gives a frustum).
**SPHERE P:** `PT center or [3P/2P/Ttr]` → `DIST radius or [Diameter]`.
**PYRAMID P:** `PT center of base or [Edge/Sides]` → `DIST base radius or [Inscribed]` → `DIST height or [2Point/Axis/Top radius]`; sides 3–32 `<4>`.
**WEDGE P:** `PT first corner or [Center]` → `PT other corner or [Cube/Length]` → `DIST height`.
**TORUS P:** `PT center or [3P/2P/Ttr]` → `DIST radius` → `DIST tube radius or [2Point/Diameter]` (tube radius < radius for ring; otherwise self-intersecting allowed with notice).
**POLYSOLID P:** `PT start or [Object/Height/Width/Justify]` (defaults from `PSOLHEIGHT`, `PSOLWIDTH`) → `PT next or [Arc/Close/Undo]`; **Object** converts a 2D curve.
**V:** primitive preview with dimension fields; grips for height/radius after creation.
**E:** `E02` any dimension ≤ 0; `E03` out of range.
**T:** BOX `0,0,0`→`10,10,10` volume 1000; CYLINDER r=5 h=10 volume 785.398±1e-6; SPHERE r=10 volume 4188.79.

### 11.2 EXTRUDE — `aq.3d.extrude` · `EXT` · 3D Tools ▸ Create (feature)
**P:** `SEL(closed profiles/faces/regions) objects to extrude or [MOde]` (MOde [Solid/Surface]) → `DIST height of extrusion or [Direction/Path/Taper angle/Expression]`.
**O:** `Direction` → `PT start` → `PT end` (vector); `Path` → `PICK(path curve)` (extrude along; swept when curved; path not perpendicular → warning); `Taper angle` → `ANG <0>` (−90…90 exclusive; positive = inward); `Expression` → `STR formula` (e.g., `width*2`).
**Feature-tree variants (parametric part workspace):** end condition `[Blind/Symmetric/To face/Through all/To next/Two sides]`, operation `[New body/Join/Cut/Intersect]`, draft angle, thin-wall (`DIST thickness [Inside/Outside/Both]`).
**V:** live shaded preview in the direction; arrow grip; height field editable; Tab cycles fields.
**E:** `E12` open or self-intersecting profile; `E10` Through-all with nothing to cut; `E16` kernel failure; `E05` path not coplanar start.
**U:** one step (adds one feature node).
**T:** a 10×10 rectangle extruded 5 → volume 500; taper 10° reduces top area per tan(10°); cut operation removes volume from the body.

### 11.3 REVOLVE — `aq.3d.revolve` · `REV`
**P:** `SEL profiles` → `PT axis start or [Object/X/Y/Z]` → `PT axis endpoint` → `ANG angle of revolution or [STart angle/Reverse/Expression] <360>`.
**O:** `Object` → `PICK line` as axis; `Reverse` flips direction; `STart angle` for partial offsets.
**E:** `E12` profile crosses the axis (self-intersecting solid); `E05`.
**V:** live revolved preview as angle changes.
**T:** rectangle 5×10 with axis along an edge → cylinder volume π·25·10 = 785.4.

### 11.4 SWEEP — `aq.3d.sweep` · `SW`
**P:** `SEL profiles` → `PICK sweep path or [Alignment/Base point/Scale/Twist]`.
**O:** `Alignment [Yes/No] <Yes>` (profile aligned perpendicular to the path); `Base point` → `PT`; `Scale` → `NUM or [Reference]`; `Twist` → `ANG or [Bank]` (bank = natural banking on 3D paths).
**Guide curves:** `[Guide]` → `SEL guide curves` (profile deformation follows).
**E:** `E12` path with sharp corners causing self-intersection ("Path kink at {x,y,z}"); `E11` guide does not intersect the profile plane.
**T:** circle swept along a straight line of length 20 → cylinder volume matches.

### 11.5 LOFT — `aq.3d.loft` · `LOFT`
**P:** `SEL cross-sections in lofting order` (at least 2; order of selection defines order) → `[Guides/Path/Cross-sections only/Settings]` <Cross-sections only>. Settings dialog: ruled / smooth fit / normal to (all, start, end, start and end) / draft angles and magnitudes / close surface or solid.
**V:** live loft; cross-section order numbered in the viewport.
**E:** `E12` incompatible open/closed sections; `E11` guides do not touch every section.
**T:** circle r=5 and square 10×10 spaced 20 apart lofts into a valid closed solid (validity check passes).

### 11.6 PRESSPULL / THICKEN / PLANAR SURFACE / CONVERT
**PRESSPULL:** `PT inside bounded area` or `PICK face` → drag or type `DIST` (positive extrudes, negative cuts); Ctrl+click picks inner faces; keep pressing to continue (REP). **THICKEN:** `SEL surfaces` → `DIST thickness` → solid. **PLANAR SURFACE:** `[Object]` → `SEL closed curves` or two corner points. **CONVTOSOLID/CONVTOSURFACE:** `SEL` → converts closed meshes/polylines with thickness.
**E:** `E12`; `E05` non-planar boundaries.
**T:** presspull of a rectangular face by 5 adds volume equal to face area × 5.

### 11.7 Booleans — UNION / SUBTRACT / INTERSECT / SLICE / INTERFERE — `aq.3d.union` etc.
**UNION:** `SEL solids/regions` (≥2) → merged. **SUBTRACT:** `SEL solids to subtract from` → Enter → `SEL solids to subtract` → Enter. **INTERSECT:** `SEL ≥2` → common volume (empty result → `E16` "No common volume"). **SLICE:** `SEL solids` → `PT first point on slicing plane or [planar Object/Surface/Zaxis/View/XY/YZ/ZX/3points]` → `PT on desired side or [Keep both sides]`. **INTERFERE:** `SEL first set` → `SEL second set` → dialog: *Interfering objects* count, *Zoom/Next/Previous*, *Create interference objects*, *Delete interference objects created on Close*, highlight color. **Robustness:** tangent/coincident faces handled by the kernel; failure → `E16` with offending faces highlighted and model unchanged.
**V:** result preview (translucent) before commit when ≤ 100k faces.
**T:** subtract a cylinder r=2 through a 10×10×10 box → volume 1000 − π·4·10 = 874.34.

### 11.8 Solid edge/face editing — FILLETEDGE / CHAMFEREDGE / SHELL / DRAFT / SOLIDEDIT
**FILLETEDGE:** `SEL edges or [Chain/Loop/Radius]` (select edges; Ctrl+click chains tangent edges) → `DIST radius <last>` (or variable: `[Variable]` → add radius points along the edge) → Enter. **Preview** with radius field; setback option for vertices. **E:** `E16` radius too large ("max allowed {value}"). **CHAMFEREDGE:** `SEL edge` → `[Loop/Distance]` → `DIST first` → `DIST second` (or `[Angle]`). **SHELL:** `PICK solid` → `SEL faces to remove` → `DIST shell offset distance` (positive inward). **DRAFT:** `SEL faces` → `PT/PICK neutral plane` → `ANG draft angle` (−90…90 exclusive; pull direction by `PT`). **SOLIDEDIT (face):** `[Extrude/Move/Rotate/Offset/Taper/Delete/Copy/coLor]`; each `SEL faces` then parameters; `Delete` heals the hole by extending neighbors (fails → `E16`). **Body:** `[Imprint/seParate/Shell/Clean/Check]`.
**T:** fillet 4 vertical edges of a box with r=1: volume reduces by 4·(1−π/4)·height... verified against analytic formula within 1e-6; validity check passes.

### 11.9 Hole wizard / Thread — `aq.3d.hole`, `aq.3d.thread`
**HOLE:** pick a face/plane → `PT hole center` (multiple points via sketch snap; REP) → panel: type (Simple, Counterbore, Countersink, Tapped/threaded), standard (ISO/ANSI metric/inch), size (e.g., M8), fit, depth (`Blind/Through-all/To face`), tip angle (118° default), tap depth, cosmetic vs modeled thread, thread class. **Preview** and a hole callout annotation is created for drawings. **E:** `E10` hole center not on a face; `E03` size not in the standard table. **THREAD:** `PICK cylindrical face` → panel (standard, size, class, length/full length, handedness) → cosmetic by default; *Modeled* option creates helical geometry (warning on performance).
**T:** M8 tapped hole depth 10 → bore Ø6.8 (tap drill) and thread note "M8x1.25".

### 11.9b Rib / Web — `aq.3d.rib`
**P:** select an open profile sketch → `[Direction: normal/parallel]` → `DIST thickness` → `[One side/Symmetric]` → extends until it meets solid faces; `E12` if the profile does not touch the body.

### 11.10 Patterns & mirror — `aq.3d.pattern`
**Linear pattern:** `SEL features/bodies` → `PICK direction` → `NUM count` → `DIST spacing` (or `Total`); second direction optional. **Circular:** `PICK axis` → `NUM count` → `ANG angle <360>`. **Curve-driven:** `PICK curve` → `NUM/DIST`. **Fill:** boundary face + spacing/margin. **Skip instances:** click instance markers to suppress. **Mirror:** `SEL` → `PICK mirror plane`. **E:** `E12` instances overlapping with Join producing invalid solid; `E18` > 10000 instances. **T:** 3×2 pattern → 6 instances at spacing.

### 11.11 Transform tools with gizmos — `3DMOVE` `3DROTATE` `3DSCALE` `3DMIRROR` `3DALIGN` `3DARRAY`
**3DMOVE:** `SEL` → gizmo appears at the centroid; **click an axis arrow** → constrained move (type `DIST`); **click a plane square** → planar move; **click the origin** → free move; `PT base point`/`PT second point` also works via Enter. **3DROTATE:** gizmo with ring per axis; click ring → `PT start`, `ANG`. **3DSCALE:** uniform/axis/plane scale. **Ctrl+click on a face/edge/vertex** (subobject) moves just that subobject (history-free). **3DMIRROR:** `SEL` → `PT first point of mirror plane [Object/Last/Zaxis/View/XY/YZ/ZX/3points]` → `Delete source objects? [Yes/No]`. **3DALIGN:** like ALIGN with 3 pairs of points. **3DARRAY:** `[Rectangular/Polar]` with levels.
**V:** ghost objects; gizmo axes colored X red / Y green / Z blue; dynamic fields.
**T:** 3DMOVE along Z by 5 with typed `5` → z +5.

### 11.12 Surface tools — `aq.3d.surf.*`
**PATCH:** `SEL edge curves` → `[Continuity/Bulge magnitude/Guides]` → surface. **NETWORK:** `SEL curves in U direction` → `SEL curves in V direction`. **BLEND:** `SEL first edges` → `SEL second edges` → `[Continuity/Bulge]`. **OFFSET:** `PICK surface` → `DIST offset [Flip direction/Both/Solid/Connect]`. **TRIM/UNTRIM/EXTEND:** `PICK surface` → `SEL cutting curves/surfaces` → `PICK area to trim`; extend: `PICK edge` → `DIST`. **FILLET (surface):** `PICK surface 1` → `PICK surface 2` → `DIST radius`. **KNIT/STITCH:** `SEL surfaces` → `Tolerance <1e-6>` → closed knit becomes solid if watertight. **Analysis:** *Zebra* (stripe size/angle), *Curvature* (Gaussian/mean map with range), *Draft* (min/max angle, pull direction), displayed with a legend. **E:** `E11` surfaces do not intersect; `E12` knit gap > tolerance (shows gap markers).
**T:** stitch 6 box faces → solid with volume equal to the box.

### 11.13 Mesh tools — `aq.3d.mesh.*`
**Primitives:** mesh box/cylinder/etc. with smoothness level (0–4). **MESHSMOOTHMORE/LESS**, **REFINE**, **CREASE** (`SEL subobjects` → `DIST crease value [Always]`), **MESHCOLLAPSE/EXTRUDE/SPLIT/MERGE/SPIN**, **MESHSMOOTH:** `SEL objects (solids/surfaces → mesh)` with tessellation settings dialog. **CONVTOSOLID:** `SEL meshes` → `Smooth optimized/Not optimized` → valid watertight mesh only (`E12` otherwise). **Mesh repair:** fill holes, remove duplicates, fix normals (auto/preview).
**T:** converting a closed cube mesh to a solid gives volume equal to the mesh volume.

### 11.14 Sheet metal — `aq.3d.sheet.*` (Pro)
**BASE FLANGE:** `SEL closed profile` → `DIST thickness` + sheet-metal rule (material, K-factor, bend radius, relief type) → body. **EDGE FLANGE:** `PICK edge(s)` → `DIST length`, `ANG angle`, position (inside/outside/material-inside), relief. **BEND/UNBEND:** `PICK line sketch on face` → `ANG` radius & direction. **UNFOLD/FLAT PATTERN:** `PICK fixed face` → flat view with bend lines and dimensioned layout, export DXF. **E:** `E03` K-factor out of 0–1; `E12` flange interferes. **T:** flat length = Σ straight lengths + bend allowance (K-factor formula) within 0.01 mm.

### 11.15 Section / flatshot — `aq.3d.section`
**SECTIONPLANE:** `PT/PICK face or [Draw section/Orthographic/Type]` → a section plane object with grips (move, rotate, size) and a live cut display; **LIVESECTION:** toggle; **GENERATESECTION:** `PICK` → dialog (2D/3D block, source objects, destination: insert as block/replace/export, update) → `PT insertion point`. **FLATSHOT:** `PICK` → dialog (destination, foreground/obscured line styles) → `PT insertion point` → 2D lines block. **E:** `E12` section plane not intersecting. **T:** section through a cylinder gives a circle of the right diameter.

### 11.16 Solid history & parametric part workspace — feature tree
**Behavior:** every history feature appears in the **Feature Tree**; **double-click** (or right-click ▸ Edit feature) reopens the tool's panel with current values and live preview; **drag** nodes to reorder (dependency-checked: invalid reorder → `E11` and snaps back); **rollback bar** (drag to a node; later features shown suppressed; *Insert here*); **suppress/unsuppress**, **delete** (children handling dialog: *Delete / Delete with dependents / Cancel*); **rename** (F2); **error markers** — failed feature red with message; downstream suppressed; the model remains open. **Sketch edit:** double-click a sketch → sketch mode (2D tools + constraints), **Finish Sketch** (checkmark) regenerates. **Regeneration** is incremental with a progress indicator if > 1 s and **Cancel**. **T:** changing an earlier extrude height regenerates later fillets; reordering invalid dependencies rejected.

### 11.17 Measure & analyze (3D) — `aq.3d.measure`
**MEASUREGEOM 3D:** distance between faces/edges/vertices (min distance, normal distance), angle between faces, area of faces, volume, bounding box; results panel with *Copy*. **Interference/clearance check:** assembly or bodies → list with distances; threshold input. **Wall thickness check** (SHOULD): `DIST min` → color map. **T:** min distance between parallel faces equals the gap.

---

## 12. ASSEMBLY TOOLS (Pro)

### 12.1 Insert component — `aq.asm.insert`
**P:** panel lists files/recent/library → click → component attached to the cursor → `PT placement point` (REP; Esc stops) → first component is **grounded** (fixed) by default (`[Ground/Float]`). **Drop onto a face** to auto-place with a coincident/flush mate preview. **E:** `E14` file missing; circular reference (assembly includes itself) → `E12`.
**T:** insert two parts; the first is fixed.

### 12.2 Mates — `aq.asm.mate`
**P:** `PICK first entity (face/edge/point/axis/plane)` → `PICK second entity` → **type auto-suggested** from the picks (coincident, concentric, parallel, perpendicular, tangent, distance, angle, flush, lock) → panel `[Type list] [Offset DIST] [Flip] [Align/Anti-align]` → **Apply** (keeps tool active, REP) / **OK**.
**Advanced mates:** Gear (`PICK 2 cylinders` + ratio), Cam, Rack-pinion, Slot, Hinge, Slider, Screw (pitch), Path.
**Solver feedback:** DOF count shown in the status bar/panel; *over-defined* → `E11` "Conflicting mates: {list}" (mate not applied; offer **Apply as reference/driven**); *under-defined* parts show a drag cursor and can be dragged within DOF.
**V:** live preview moves the component to the proposed mate; flip arrows.
**T:** concentric + coincident fully constrains a pin in a hole (DOF=1 rotation about the axis, 0 when locked).

### 12.3 Drag, Move, Rotate component — `aq.asm.drag`
**Behavior:** drag an unfixed component; it moves within its DOF; **collision detection** option stops at contact (`[Collision/Physical dynamics]`); **Esc** returns to the last solved state. **Move/Rotate component** tools: gizmo (as 11.11) for free (unconstrained) motion.

### 12.4 Explode view — `aq.asm.explode`
**P:** `SEL components` → `PICK direction/axis` or drag gizmo → `DIST` → repeats per step; **Auto-explode** (radial/regular); steps list with reorder/animate; trajectory lines toggle; **Collapse** restores. **T:** explode step distance 50 along Z moves selected components exactly 50.

### 12.5 Motion study — `aq.asm.motion`
**Behavior:** timeline: add **Motor** (`PICK component/face` → type rotary/linear, speed/profile), **Spring/Damper**, **Contact** (`SEL`), **Gravity**; **Play** (calculate then play), scrub bar, **Stop at collision** option; results plot (position/velocity/force); export **MP4/GIF**. **E:** `E11` mechanism over-constrained at t=…; time step too small warnings. **T:** a crank-slider gives piston position matching analytic formula within 0.1%.

### 12.6 BOM — `aq.asm.bom`
**Behavior:** **Insert BOM table** (drawing) or **BOM editor** (assembly): columns (Item, Part number, Description, Material, Qty, Mass, custom properties), **Structured/Parts-only**, roll-up of sub-assemblies, sort, renumber, **Item numbers** follow; **Export** CSV/XLSX; balloons linked (`BALLOON`: `PICK component` → `PT leader location` → `PT balloon location`). **T:** quantities equal instance counts.

### 12.7 Replace / Mirror component, large-assembly tools
**REPLACE:** `PICK component` → file → mates are retained where references map (list of broken mates for remapping). **MIRROR COMPONENT:** `SEL` → `PICK plane` → new mirrored part/instance. **Large-assembly mode:** lightweight load; `Resolve` (right-click) loads full detail; **Isolate** (hide all else), **Hide/Show**, **Suppress**; **Level of detail** presets. **T:** opening 1,000 parts in lightweight mode within the time target.

### 12.8 Interference/Clearance in assemblies — see 11.17 and §5.16 of Volume 3.

---

## 13. DRAWINGS FROM 3D (Drawing workspace)

### 13.1 Base view — `aq.dwg.baseview`
**P:** panel `[Model source: Current/File]` → orientation (Front/Top/Right/…/Iso/Custom via viewcube), scale (list/custom), display style (Hidden/Visible/Shaded), options (tangent edges, thread display, bend lines for sheet metal) → `PT view location` (click places; REP creates the projected views as you move the cursor off the base view: `PT projected view location` clicks, Enter to finish).
**V:** the view preview with its bounding box.
**E:** `E14` source missing; `E03` scale out of range.
**T:** Front view of a 100×50×20 box at 1:2 → rectangle 50×25.

### 13.2 Projected / Auxiliary / Section / Detail / Broken views
**PROJECTED:** `PICK parent view` → `PT location` (direction from cursor: orthographic or isometric on diagonal) → REP. **AUXILIARY:** `PICK parent view` → `PICK reference edge` → `PT location`. **SECTION:** `PICK parent view` → `PT start of cutting line` → `PT next… or [Offset/Aligned/Half]` → Enter → `PT view location`; cutting plane line with arrows and labels (A-A); hatch per material; *Section scope* (`Slice/Full/Align`). **DETAIL:** `PICK parent` → `PT center` → `PT/DIST radius` (circle/rect/polygon boundary) → `PT location`; scale default 2× parent; label B. **BROKEN:** `PICK view` → `PT first break line` → `PT second` → `DIST gap` → `[Style: structural/simple]`. **CROP:** `PICK view` → `[Draw boundary/Select closed]`. **All views are associative**: model change → view marks *Out of date* (yellow icon) → *Update* (single/all) with a change report. **Edit view:** double-click → panel with the same fields.
**T:** section view hatch shows only cut faces; moving the cutting line updates the view.

### 13.3 Drawing annotations from model
**Auto-dimension** (`AUTODIM`): `SEL view` → `[Overall/Features/Holes/All]` → places dimensions with avoidance. **Retrieve model dimensions:** `SEL view` → panel listing model dimensions to import. **Hole callout, thread note, center marks/centerlines (auto), surface finish** (`PT` + dialog), **weld symbol** (`PICK edge` → dialog), **balloons**, **datum features/frames** (GD&T), **revision table**, **tables**. **Dimension placement** follows the Volume 2 rules (4.6). **T:** hole callout text equals the hole feature's definition.

### 13.4 Sheet formats and title blocks
**NEWSHEET:** dialog: format (A0–A4/ANSI/Arch), orientation, title block template, scale default, projection angle (first/third), units → sheet created as a layout. **Title block fields** are editable inline (double-click → field editor); linked to drawing/sheet-set properties. **T:** sheet number field updates when the sheet is moved in the set.

---

## 14. SIMULATION, RENDER & VISUALIZATION TOOLS (Pro)

### 14.1 Static stress analysis — `aq.sim.static`
**Workflow panel (tabs):** *Study* (`STR name`, type) → *Materials* (assign by body; defaults from library) → *Fixtures* (`PICK faces/edges/points` → type fixed/roller/hinge/prescribed displacement) → *Loads* (force/pressure/gravity/torque/bearing: `PICK faces` → `DIST value` + `PICK direction` + `[Normal/Selected direction]`) → *Contacts* (bonded default / no-penetration / surface-to-surface) → *Mesh* (global size slider, **local refinement** `PICK` + size, curvature-based, quality metrics) → **Run** (progress + cancel + log) → *Results*: **Stress (von Mises), Displacement, Strain, Factor of safety** with legend (auto/custom range), deformed shape scale, probe `PT` (value at point), animation, **section clip**, **mesh convergence plot** (adaptive h-refinement option), **report** (PDF/HTML). **Validation:** warn about unconstrained rigid-body motion (`E11` "Model is not fully constrained"), distorted elements, singularities near point loads.
**E:** `E16` meshing failure (lists faces); `E02` load ≤ 0.
**T:** cantilever beam tip load vs analytic deflection `PL³/3EI` within 2% at the finest mesh.

### 14.2 Thermal / modal / buckling (SHOULD)
**Thermal:** thermal loads (temperature, heat flux, convection, radiation), steady/transient. **Modal:** number of modes `<5>`, frequency range, results as mode list with animation. **T:** first mode of a simple beam within 2% of the analytic frequency.

### 14.3 Tolerance stack-up — `aq.sim.stack`
**P:** `PICK start feature` → `PICK next dimension…` (chain; direction ±) → tolerance values read from dimensions or typed → methods **Worst-case / RSS / Monte-Carlo (`NUM samples <10000>`)** → result: nominal, min, max, histogram, contributor ranking. **T:** worst-case equals the sum of tolerances.

### 14.4 Animation and turntable — `aq.sim.anim`
**Turntable:** `PICK axis [Z default]` → duration, FPS, resolution → Render → MP4/WebM; **Camera path:** keyframes with `PT` camera/target at time `t`; scrub; **Export** with progress/cancel.

### 14.5 Result display tools (all simulation results)
Legend editor (min/max, number of colors, scheme); **Probe** (click for value), **Iso-surface/section clip**, **Compare studies** (side by side), **Export** (CSV nodes, image, report). **T:** probe returns the nodal value at the picked point.

---

## 15. PIPING, AQUA, HYDRAULIC & CIVIL TOOLS

> Common piping rules: (1) the **active line** (line number), **spec**, **size** and **reference elevation** (centerline/BOP/TOP) are shown on the status bar and used as defaults; (2) every new component is **connected through ports**; port connection is checked on creation; (3) spec resolution never silently defaults — a missing catalog item gives `P01`; (4) all changes re-run the **connectivity validator** incrementally; (5) every command is one undo step and updates **line number, tags and MTO** automatically; (6) results of calculations carry the notice "Preliminary — engineer review required".

### 15.0 Piping error and notice codes
| Code | Meaning | Default text |
|---|---|---|
| P01 | No catalog item matches spec rule | "Spec {spec} has no {type} for size {size}. Add a rule or choose another size." |
| P02 | Port size/end-type mismatch | "Cannot connect: {A} ({size},{end}) to {B} ({size},{end})." |
| P03 | Route blocked / no path found | "No route found within the rules. Relax: {list}." |
| P04 | Rule violation (min straight length, bend radius, spacing, cover, slope) | "{rule}: {value} < minimum {min}." |
| P05 | Open end / disconnected island | "Open end at {tag}." |
| P06 | Flow direction conflict | "Flow conflict at {tag}." |
| P07 | Duplicate tag / line number | "Tag {tag} already in use." |
| P08 | Hydraulic input invalid | "Network input invalid: {reason}." |
| P09 | Solver did not converge | "Not converged after {n} iterations; worst link {id}." |
| P10 | Missing elevation/terrain/data | "No elevation data at {location}." |

### 15.1 PIPE (draw) — `aq.pipe.route` · `PIPE` · Piping ▸ Route
**P:** 1 `PT start point or [Port/Line/Spec/Size/Ref elevation/Slope]` (defaults from the status bar; clicking near an open port snaps to it, **Port** snap marker is a green square) → 2 `PT next point or [Elbow angle/Slope/Size/Undo/Close]` → loop; Enter ends.
**Typed input:** `DN150` sets size; `@5<90` relative; `slope 0.5%` sets slope for the next segment; `EL 3.5` sets elevation; direct distance entry works.
**Auto-fittings:** at each direction change an elbow is inserted per spec (90° LR/SR or the specified angle/mitre rule); at size change, a reducer (concentric/eccentric per rule); at a connection to an existing run mid-pipe, a **branch** per the branch table (tee/olet/saddle) with the option `[Tee/Olet/Saddle]` shown in the dynamic tooltip.
**V:** rubber-band pipe at its actual OD (insulated OD if insulation applies) with centerline; slope/elevation/length fields; rule violations render the preview **red** with the rule name in the tooltip.
**Behavior:** crossing existing pipes does not auto-connect unless `Connect` is clicked on a port or pipe (then branch logic applies); if the next point lies on an existing pipe → asks `Branch here? [Yes/No]`.
**E:** `P01` missing fitting; `P04` violation (command continues but the point is rejected); `P02` end types incompatible with a transition option offered `Insert adapter? [Yes/No]`.
**U:** one step for the entire run; `Undo` option removes the last segment.
**T:** points `(0,0,0)`→`(10,0,0)`→`(10,5,0)` with spec CS-150#, DN100 → 2 pipes + 1 elbow, all ports connected, line number assigned.

### 15.2 AUTO-ROUTE — `aq.pipe.autoroute` · Piping ▸ Route
**P:** `PICK start port` → `PICK end port` → panel: **Preferences** (min bends ↔ min length weight, preferred elevations, avoid zones, allow rack levels, slope), **Rules** (shown, editable), `Generate` → shows up to 3 candidate routes (colored) → **Accept** / **Next candidate** / **Edit manually** (route becomes a normal pipe run) / **Cancel**.
**Behavior:** deterministic result for the same inputs; routes avoid hard obstacles (structure/equipment envelopes + clearances) and prefer soft zones' avoidance; the path is smoothed (straightened, snapped to rack elevations) before fittings are inserted.
**E:** `P03` no route — dialog lists blocked rules and offers to relax them or show the obstruction.
**T:** ports on opposite sides of a wall with one opening → route passes through the opening with ≤ planned bends.

### 15.3 SLOPE (gravity pipe) — `aq.pipe.slope` · Piping ▸ Route
**P:** `PICK pipe segment(s)` → `[Gradient/Invert levels/Cover]` → `NUM gradient % (1:n or %)` or `DIST start invert` + `DIST end invert` → `[Hold: Start/End/Midpoint] <Start>` → applied; downstream elevations of connected gravity pipes are shifted (preview with a confirmation list if more than 5 objects change).
**Checks:** min/max slope by diameter/material (`P04`), min cover, drop at manholes.
**T:** 100 m pipe at 0.5% → end invert 0.5 m lower.

### 15.4 RACK route (parallel runs) — `aq.pipe.rack`
**P:** `SEL lines or PICK ports` → `PICK rack centerline/path` → `[Spacing/Tier/Elevation]` → parallel runs with OD+insulation+clearance spacing, auto-offset elbows at turns (nested radii). **T:** 3 lines keep constant spacing around a corner.

### 15.5 FITTING — `aq.pipe.fitting` · Piping ▸ Components
**P:** the **Spec Browser** palette lists spec items filtered by line spec and size; **click an item** → ghost attached to the cursor with ports shown. `PT insertion point` (snap to ports/pipe ends/pipe centerline) → `ANG rotation` or **R** key rotates 90°/**Tab** cycles port alignments → **if inserted mid-pipe, the pipe is split** and both parts connected (cut-in with the correct fitting take-out). **Options:** `[Flip/Size/Spec/Orientation]`.
**V:** ports highlighted (green = compatible, red = incompatible); distance to neighbors per min-spacing rules.
**E:** `P01`, `P02`, `P04`.
**T:** inserting a tee in a 100 mm pipe splits it correctly; take-out accounted for in cut lengths.

### 15.6 VALVE / in-line — `aq.pipe.valve`
**P:** same as FITTING (PT on pipe, **orientation prompt for the actuator/handwheel**: `[Up/Down/Left/Right/Angle]` → `ANG`), tag assigned (`V-<seq>`); shows the **maintenance envelope** (handwheel swing) as a translucent volume and warns when clashing. **Control valve** adds actuator selection; **PRV/check** includes flow-direction arrow (`[Flip flow]`). **Hydrant/air valve (Aqua):** placement on mains with `[Branch tee/Saddle]` & chamber option.
**T:** gate valve inserted in a run has two connected flange ports and a tag.

### 15.7 FLANGE & BOLT SET — `aq.pipe.flange`
**P:** `PICK pipe end/port or fitting port` → flange type from spec (WN/SO/blind/…) auto-selected → **Bolt set** auto-generated when two flanges mate: gasket + bolts/studs (count, diameter, length computed from flange thickness + gasket + nuts/washers) → `Rotation [Straddle/On holes] <Straddle>`. **Blind flange/spectacle blind:** `PICK open flanged port`.
**E:** `P02` mismatched ratings; `P01` missing gasket spec.
**T:** DN100 150# flange pair → 8 bolts, length per the stack-up.

### 15.8 SUPPORT — `aq.pipe.support`
**P:** `PICK pipe segment or PT location on pipe` → type list (hanger, shoe, guide, anchor, spring, rest) → `DIST distance from reference` → `PICK/PT structure attachment (optional)`. **Auto-place:** `SEL lines` → spacing table → preview markers → `Accept/Edit`. **Load:** estimated from pipe + fluid + insulation weights. **E:** `P04` spacing exceeded (warning with the max span).
**T:** auto-place on a 12 m run with a 4 m max span → ≥ 3 supports.

### 15.9 EQUIPMENT & PORT DEFINITION — `aq.pipe.equipment`, `aq.pipe.portdef`
**Insert equipment:** library item or imported STEP → `PT location` → `ANG rotation` → tag prompt. **PORTDEF (for imported solids):** `PICK equipment` → `PICK face or edge circle` for each nozzle → panel: name, **size**, **end type**, rating, **direction (flip)**, service → port marker added (cone/arrow). Nozzle table reviewed → `Save as library item`. **E:** `E12` face not circular/planar for a port.
**T:** a pump with two nozzles accepts connections only with matching sizes.

### 15.10 Edit tools — Change size/spec, Insert in run, Heal, Flip, Swap, Break, Merge — `aq.pipe.edit.*`
**CHANGE SIZE:** `SEL pipes/fittings or PICK line` → `[Size/ Whole line/ From here to end]` → `DIST/STR new size (DN)` → reducers inserted at boundaries; preview lists the changes; confirm. **CHANGE SPEC:** same selection → pick spec → components re-resolved; items without match are listed with `P01` and *left unchanged and flagged*. **INSERT IN RUN:** like FITTING. **HEAL (delete-and-heal):** `SEL component(s)` → deletes and: joins pipes if collinear; otherwise leaves an open end marker (`P05`). **FLIP/ROTATE:** `PICK component` → `[Flip/Rotate 90/Angle]` keeping ports connected (pipes follow if `Stretch` is on). **SWAP:** `PICK component` → list of compatible items (same ports) → replace. **BREAK:** `PICK pipe` → `PT` → pipe split with a union/coupling option; **MERGE:** `PICK two pipes` → join.
**Stretch/move behavior:** moving a fitting or equipment with connected pipes stretches the pipes (ports stay connected) subject to rules; if a rule fails → `P04` and the move is rejected with the violating rule highlighted.
**T:** change size DN100→DN150 on a segment inserts two reducers; undo removes them.

### 15.11 Connectivity VALIDATOR — `aq.pipe.validate`
**Behavior:** runs on demand and incrementally; **Validation panel**: severity (Sev-1 error, Sev-2 warning, Sev-3 info), category (open end, size mismatch, spec mismatch, zero-length, overlap, flow conflict, duplicate tag, missing spec item), message, object; **click** = zoom and select; **right-click** = *Fix (if auto-fixable), Ignore with justification, Isolate line*. **Issue gate:** `ISSUE` command refuses to publish while Sev-1 errors exist (`P05/P02/P06`).
**T:** deleting a middle pipe creates two open-end Sev-1 items.

### 15.12 Line, tag and number tools — `aq.pipe.line`
**LINE MANAGER palette:** tree of lines; right-click → *New line* (`STR number` pattern fill-in dialog: area, service, size, spec, seq auto), *Rename* (propagates), *Merge/Split line*, *Color by*, *Isolate*, *Select all components*. **RENUMBER:** `SEL` → pattern/start → preview → apply; duplicate → `P07`. **TAG:** `PICK component` → `PT tag location` → dialog (tag, description). **T:** renaming a line updates tags, drawings and MTO.

### 15.13 Underground design — TRENCH / PROFILE / MANHOLE / THRUST BLOCK / TERRAIN
**TRENCH:** `PICK pipe run` → panel (bedding thickness, surround, side clearance, side slope, min/max cover, backfill zones) → trench solid created (also for take-off); `P04` cover outside limits.
**TERRAIN:** `FILE` (CSV points/LandXML/DEM) → `Import options` (CRS, units) → TIN built; edit: add breakline (`PICK polyline`), exclude boundary; contours (`DIST interval`).
**PROFILE:** `PICK alignment/pipe run` → panel (horizontal scale, vertical exaggeration, bands list) → `PT profile origin` → profile view with ground, pipe crown/invert, cover, manholes, crossings, gradient labels; **associative**; editing a pipe in the profile (drag invert grip) updates the model with a confirmation of affected elements; crossings list.
**MANHOLE:** `PT location or PICK node` → type list (circular 1000/1200/…, rectangular, drop) → inlet/outlet inverts set from connected pipes; **Auto-place**: `PICK run` → rules (max spacing, direction/size/grade change) → preview markers → Accept. **Schedule:** auto table (ID, cover level, invert levels, depth).
**THRUST BLOCK:** `PICK bend/tee/dead-end` → panel: pressure `NUM bar`, soil bearing `NUM kPa`, safety factor → computes thrust F and bearing area, creates block geometry; `P04` if no feasible geometry. **Preliminary** notice.
**E:** `P10` missing terrain at a pipe point.
**T:** profile of a 100 m pipe at 0.5% shows invert levels and cover consistent with terrain; thrust of a 90° bend at 10 bar, DN300: F = 2·P·A·sin(45°).

### 15.14 HYDRAULICS — NETWORK BUILD / RUN / RESULTS — `aq.hyd.*` · Aqua ▸ Network
**NETWORK BUILD:** `SEL lines or network` → builds nodes/links from the piping graph → **Review table** (node demands, elevations, link diameters, roughness, K) with cell editing; highlights missing data (`P08`) → *Accept*. **Components:** `PUMP` (`PICK link/PT` → curve editor: 1-point/3-point/multi-point/power/speed), `VALVE` (type PRV/PSV/FCV/TCV/PBV/GPV + setting), `TANK/RESERVOIR` (geometry/levels), **Controls** (simple/rule-based editor), **Demand patterns** (time multipliers), **Scenarios** (A/B).
**RUN:** options panel (Steady / EPS, time step, duration, headloss formula, tolerances, max iterations) → **Run** (progress, Cancel) → **Result summary**: status chip (converged/not), iterations, balance, warnings list. **Errors:** `P08` invalid input (blocking, listed), `P09` non-convergence (shows worst link, suggestions).
**RESULTS:** color-by (pressure/head/demand/velocity/headloss/flow/age), legend editor, **time slider** (EPS), **graphs** (node/link time series, pump curves with operating point, tank levels), **tables** (sort/filter/export), **profile HGL overlay**, **scenario compare**, **report** (PDF/XLSX with the preliminary notice). **SIZING assistant:** `SEL pipes` → criteria (velocity max, headloss/km max, standard sizes) → proposed sizes preview → Apply (one step). **FIRE FLOW:** `PICK hydrant node` → `NUM flow` → residual pressure check.
**Validation display:** every result shows solver version and tolerance; mass-balance residual shown.
**T:** a 3-node benchmark reproduces reference heads within 0.1%; invalid diameter 0 triggers `P08`.

### 15.15 GRAVITY SEWER design — `aq.hyd.sewer`
**P:** `SEL sewer lines` → panel (design flow source, Manning n, min/max velocity, min cover, max depth ratio y/D, min slope by diameter) → **Design/Check**: calculates capacity %, y/D, velocity, Froude, surcharge flags per pipe; **Auto-slope** proposes slopes/inverts respecting manhole drops; results as a table + color by capacity; **Profile** link. **E:** `P08` missing flows. **T:** D=0.3, n=0.013, S=0.005 → full-flow capacity ≈ 0.068 m³/s (verify against independent calculation).

### 15.16 ISO / SPOOL / MTO / REPORT tools — `aq.iso.*`, `aq.rep.*` · Piping ▸ Output
**ISOMETRIC:** `SEL line/spool/area` (or `Line list`) → panel: **orientation** (Auto/NE/NW/SE/SW), sheet size/template, style preset, spool breaks (by length/weight/field welds), dimension set (overall/runs/offsets/elevations), include (BOM, weld list, cut list, supports, flow arrows, notes) → **Preview** (zoom/pan; drag text to reposition; locked positions persist) → **Generate** sheets (one per spool) → opens as layout sheets; **associative status** (stale marker if model changes; *Update*). **E:** `P05` open ends prevent generation; `P01` missing take-out data.
**SPOOL split:** `SEL line` → rules or `PT` manual break points (shop/field weld type) → spool IDs; **cut-length** table with take-outs/gaps. **T:** reassembly of a spool's cut lengths reproduces the centerline within 0.1 mm.
**MTO / REPORT DESIGNER:** report list (MTO, BOM per iso, weld list, support list, valve list, instrument index, line list, equipment list, tie-in list, hydrotest packages, manhole schedule, trench volumes) → `[Scope: Project/Area/Line/Selection]` → grouping/sorting/filters/unit prices → **Preview** → **Export** PDF/XLSX/CSV/HTML → stale warning if the model changed since the last run. **Change report** between revisions. **T:** MTO pipe length equals the sum of centerline lengths ±0.01 mm.

### 15.17 CLASH — `aq.clash.*` · Piping ▸ Validate
**P:** panel `Rules` (Test A set `SEL/discipline` vs Test B set, type Hard/Clearance, tolerance `DIST`, ignore same-line, include insulation/maintenance envelopes) → **Run** (progress, Cancel) → **Results list** grouped; each clash: ID, status (New/Active/Reviewed/Approved/Resolved), distance, items, assignee, comment; **click** = zoom + isolate the pair with a clash marker; right-click = *Approve with comment, Assign, Create viewpoint, Ignore*; **Rerun** shows new/resolved diff; **Report** (PDF/XLSX/HTML) with snapshots. **Incremental:** after edits, only affected objects are retested.
**T:** a seeded-clash model returns 100% of known clashes; approving one removes it from the active count.

### 15.18 P&ID — `aq.pid.*` · Piping ▸ P&ID (Piping Pro)
**LINE:** `PT start` → `PT next` … (orthogonal by default) → on ending at a symbol port it connects; line number dialog (area/service/size/spec/seq). **SYMBOL (equipment/valve/instrument):** library palette → click → `PT location` → `ANG rotation` → tag dialog (tag, description, data-sheet link); instruments with **loop tags** (`LIC-101`). **OFF-SHEET CONNECTOR:** `PT` → `STR destination drawing/line`. **CONSISTENCY CHECK:** `P&ID ↔ 3D` → compares lines/sizes/specs/valves/instruments/equipment/flow direction → panel *Missing in 3D / Missing in P&ID / Mismatch* with navigate-to-both, *Accept override* (justification logged). **LISTS:** line/equipment/valve/instrument lists auto-generated. **T:** adding a valve in the P&ID only → listed as "missing in 3D".

### 15.19 SPEC EDITOR & CATALOG BUILDER — `aq.cat.spec`, `aq.cat.catalog`
**SPEC EDITOR:** list of specs (New/Copy/Delete/Import/Export); spec page tabs: *General* (material, rating, corrosion allowance), *Size range*, *Components* (type × size grid with catalog item pickers), *Branch table* (run × branch matrix: Tee/Reducing tee/Olet/Saddle/Stub-in), *Rules* (min straight length, long-radius elbows, olet threshold…), *Test* (validation: attempts to resolve every size × type and lists gaps). **Save** blocked if validation has errors (`P01` lists missing).
**CATALOG BUILDER:** import CSV/XLSX → column mapping → geometry template binding (parametric model with parameter names) → **port definitions** → validation (missing dims, inconsistent ports, duplicate IDs) → source/license fields required (`E13` if blank) → Publish to library. **T:** spec Test lists every missing item for a deliberately incomplete spec.

### 15.20 INTEROP tools — `aq.io.*`
**EPANET IMPORT/EXPORT:** `FILE` → options (units, map to network or create new) → **Mapping report** (mapped/unmapped/lossy) → result. **PCF EXPORT:** `SEL lines/spools` → file with components, coordinates, attributes. **IFC IMPORT/EXPORT:** options (entity mapping table, property sets) → report. **LANDXML/CSV IMPORT** (terrain/alignments/points): CRS & units dialog + preview. **STEP IMPORT of equipment:** options (assembly structure, units) → `PORTDEF` suggested. **T:** EPANET round trip preserves nodes/links/curves.

### 15.21 Piping-specific drawing-production tools — `aq.pipe.draw.*`
**PLAN/ELEVATION/SECTION views from 3D:** as 13.x with piping style: single/double-line threshold, auto gaps/breaks at crossings, flow arrows, line-number labels at intervals (`DIST`), elevation labels (EL/BOP/TOP), slope annotation, coordinate callouts, size tags, equipment/valve tags, keynotes, legends, match lines. **PLAN-AND-PROFILE SHEET:** `PICK alignment` → `[Sheet template/length per sheet/scales]` → creates sheets with plan on top and profile below, aligned by chainage. **DETAIL INSERT:** `PICK detail from library` (trench/manhole/thrust block/hydrant) → `PT` → parameters auto-filled from the model. **T:** crossing lines show a break in the lower line.

---

## 16. COLLABORATION, REVIEW & MISC TOOLS

### 16.1 Markups & comments — `aq.col.markup`
**P:** `[Cloud/Text/Arrow/Measure]` → `PT` placement → text input → saved with viewpoint; **comment thread** panel: reply, status (Open/Answered/Closed), assign; filtering; **export review package**. **T:** markup anchors to model coordinates and reappears in the saved viewpoint.

### 16.2 Share / Publish link / Version history (Enterprise) — `aq.col.share`
**Share:** dialog: recipients, permissions (view/comment/edit), expiry → link; **Version history:** list of saves with author/date/size → *Open/Restore/Compare*. **E:** `E19` unlicensed.

### 16.3 Express-style tools (SHOULD)
**BATCH TEXT EDIT (TXT-FIND):** `SEL` → find/replace across selected text objects with counts; **BREAKLINE:** `PICK line` → `PT start` → `PT end` → breakline symbol inserted; **SUPERHATCH:** `[Image/Block/External reference/Wipeout]` → `PT insertion`; **EXTENDED CLIP/ROTATE BY OBJECT (ROTATE-BY-OBJECT):** `SEL` → `PICK reference object` → align rotation. **T:** BREAKLINE inserts a block with the break marks between the two points.

### 16.4 Quick Properties & Rollover Tooltips — `aq.ui.quickprops`
**Behavior:** on selection a compact panel (location configurable) lists the **customized properties** for that type (e.g., circle: layer, color, radius, area); edit inline → applies immediately (one undo step); **Rollover tooltips** on hover show the same read-only. **Customize:** `CUI ▸ Quick Properties`. **T:** editing the radius in the panel updates the circle.

### 16.5 Notifications, Start tab, Recent documents
**Start tab:** *Recent* (pin/unpin, thumbnails, open folder), *Templates*, *Learn* (tutorials), *What's new*, *Notifications*; **Notification center:** non-blocking toasts for xref changes, license warnings, recovered files; each has an action link; dismissible; stored in the log.

---

## 17. COVERAGE MATRIX (Every Tool Named in Volumes 1–3)

Legend: ✔ = full interaction entry in this file · ◐ = covered by a shared entry (the entry named) · ▲ = covered at framework level only (apply §1.13 template when implementing; see §18).

| Area | Tools | Where |
|---|---|---|
| **Draw** | Line, Polyline, Circle (all 5), Arc (all 11), Ellipse/arc, Rectangle, Polygon, Slot, Spline (fit/CV), Xline, Ray, Mline, Point, Divide, Measure, Donut, Helix, Hatch, Gradient, Boundary, Region, Revision cloud, Wipeout, Table, Sketch | ✔ §2.1–2.21 |
| **Modify** | Erase, Copy, Move, Rotate, Scale, Mirror, Stretch, Offset, Trim, Extend, Fillet, Chamfer, Blend, Break, Break at point, Join, Lengthen, Explode, Align, Reverse, Overkill, Draw order, Array (3 types), Pedit, Splinedit, Hatchedit, Group/Ungroup, Matchprop, Properties, Flatten, Scale/Justify text, Grips, Select similar/Qselect/Filter | ✔ §3.1–3.31 |
| **Text** | Text, MText (editor), Textedit, Text style, Spell, Find, Field | ✔ §4.1–4.5 |
| **Dimensions** | Linear, Aligned, Angular, Arc, Radius, Diameter, Jogged, Ordinate, Baseline, Continue, Qdim, Smart Dim, Space, Break, Edit, Text edit, Style manager, Reassociate, Tolerance, Center mark/line | ✔ §4.6–4.21, 4.28 |
| **Leaders / tables / annotation scale** | Multileader (+edit/align/collect/style), Table (+style, editing, formulas, data link, export), Annotative tools, Scale list | ✔ §4.22–4.27 |
| **Inquiry** | Dist, Area, Volume, Massprop, List, ID, Radius, Angle, Measuregeom, Quickcalc, Status, Time, Compare | ✔ §5 |
| **Layers & properties** | Layer manager (new layer, color, etc.), Laymcur, Layprev, Laymatch, Layiso/Layuniso, Layfrz/off/lck/ulk, Laymrg, Laydel, Laywalk, Layer states, Layer translator, Color/Linetype/Lineweight/Transparency/Plot style, LTSCALE | ✔ §6 |
| **Blocks & references** | Block, Insert, Wblock, Block editor (dynamic), Attdef/Attedit/Battman/Attsync, Xref (attach, bind, clip, refedit…), Image/PDF/SVG underlays, Tool palettes, Content browser, Data extraction, Data link, Hyperlink | ✔ §7 |
| **View & navigation** | Zoom, Pan, Orbit/Walk/Fly/Camera, Named views/ViewCube, Vports, UCS, Visual styles, Grid/Snap/Ortho/Polar/Otrack/Dynmode, Regen/Redraw, Clean screen, Materials/Lights/Render | ✔ §8 |
| **Constraints & parameters** | Geometric (13), Dimensional (8), Convert, Parameters manager, Auto-constrain, Show/Hide | ✔ §9 |
| **Files & settings** | New/Open/Save/Save as/Close/Recover, Units, Options, Drafting settings, Selection settings, Plot/Page setup/Publish, MVIEW/VPCLIP/MSPACE/PSPACE, Sheet set, CUI/Alias/Script/Macro, Workspaces, Purge/Audit/Recover, eTransmit/Archive/Export/Import | ✔ §10 |
| **Snaps, tracking, dynamic input, selection methods** | All 20 object snaps, polar, otrack, ortho, grid, snap, iso draft, dynamic input, selection cycling | ◐ §1.3, §1.4, §1.6, §8.7, §10.4 (snap list and settings: Volume 2 §5) ▲ per-snap marker behavior: see §18.1 |
| **3D primitives & features** | Box, Cylinder, Cone, Sphere, Pyramid, Wedge, Torus, Polysolid, Extrude, Revolve, Sweep, Loft, Presspull, Thicken, Planar surface, Convert, Booleans (union/subtract/intersect/slice/interfere), Fillet/Chamfer edge, Shell, Draft, Solid edit, Hole, Thread, Rib/Web, Patterns, Mirror, 3D move/rotate/scale/mirror/align/array, Surfaces (patch, network, blend, offset, trim, extend, fillet, knit/stitch, analysis), Mesh tools, Sheet metal, Section/Flatshot, Feature tree/rollback, 3D measure | ✔ §11 |
| **Assemblies** | Insert, Mates (all types), Drag/Move/Rotate, Explode view, Motion study, BOM/Balloons, Replace/Mirror, Large-assembly mode, Interference | ✔ §12 |
| **Drawings from 3D** | Base/Projected/Auxiliary/Section/Detail/Broken/Crop views, Auto-dimension, callouts, sheet formats/title blocks | ✔ §13 |
| **Simulation & visualization** | Static stress, Thermal, Modal, Stack-up, Turntable/Camera animation, Result tools | ✔ §14 |
| **Piping & water** | Pipe, Auto-route, Slope, Rack, Fitting, Valve, Flange/Bolts, Support, Equipment/Port definition, Edit tools, Validator, Line manager/Tags, Trench, Terrain, Profile, Manhole, Thrust block, Network build/Run/Results/Sizing/Fire flow, Gravity sewer, Iso/Spool/MTO/Reports, Clash, P&ID, Spec editor, Catalog builder, Interop, Piping drawing production | ✔ §15 |
| **Collaboration / misc** | Markup, Share, Version history, Express-style tools, Quick properties, Start tab/notifications | ✔ §16 |

---

## 18. ITEMS THAT ARE ONLY PARTLY DEFINED — Read Before Using (Honest Gaps)

I am listing these so nothing is hidden. They are **specified at framework level** and must be expanded with the §1.13 template when you implement them:

### 18.1 Per-snap marker behavior
Volume 2 §5.1 lists every snap and what it snaps to. This volume defines how snaps resolve (§1.3). **Still to write per snap:** the exact marker shape/size, hover tooltip text, snap priority numbers, and tolerance for deferred perpendicular/tangent. *Rule until then:* marker colors/shapes from Volume 2 §5.1; priority = Endpoint > Intersection > Midpoint > Center > Quadrant > Tangent > Perpendicular > Nearest; tolerance = aperture size.

### 18.2 Less-common commands from Volume 2 §4 not given a full entry
These follow the **nearest listed tool's** behavior and the §1 framework: SKETCH variants, MLEADER legacy `QLEADER`/`LEADER`, `DIMCENTER`, `DIMINSPECT`, `MULTIPLE` (covered §1.11), `REVERSE` beyond §3.19, `SCALELISTEDIT` (covered §4.27), `ISOLATEOBJECTS/HIDEOBJECTS/UNISOLATEOBJECTS` (`SEL` → hide/isolate; status-bar lightbulb toggles; restoring shows all), `OOPS`, `QUIT`, `DBLIST`, `LANGUAGE`, `PROFILES` (list, set current, add, rename, delete, import/export `.profile`), `TEMPLATE` handling (§10.1), `OVERKILL` (covered), `3D print check` (SHOULD), `Point cloud` tools (MAY).

### 18.3 3D tools with more sub-options than shown
`SOLIDEDIT` body/face sub-commands, `SURFACE` analysis display controls, `MESH` primitive-specific prompts, and `FLATSHOT` styling: the main flow is defined; secondary dialogs (e.g., every field of the Visual Styles Manager) follow Volume 2 §15 field lists.

### 18.4 Customization dialogs
CUI/alias/workspace behavior is defined at the interaction level (§10.9–10.10). Field-by-field layouts of each CUI pane are not drawn out.

### 18.5 Vertical packs
Fire protection, plumbing, point-cloud, and electrical/structural packs (Volume 2 §21, Volume 3 §5.10–5.11) are **not** given tool-by-tool interaction here. Use the §1.13 template and the piping patterns in §15 (specs, ports, validators, reports).

### 18.6 Exact pixel layouts and wording
Dialog layouts, icon artwork, and final prompt wording are design deliverables for your UX team; this file defines **behavior and logic**, not visual design.

---

## 19. RULES FOR ANY NEW OR UNLISTED TOOL (so nothing is left behind)

1. **Fill the §1.13 template** completely (prompt flow, options, defaults, preview, errors, undo, tests ≥ 2).
2. **Reuse the standard behaviors:** `SEL` (§1.6), point resolution (§1.3), options switching (§1.7), error codes (§1.9) — no custom variants unless justified in an ADR.
3. **Prompts must be translatable** (`cmd.<tool>.<prompt-id>`), and have a command-line, dynamic-input and API form.
4. **Defaults are sticky** (§1.11) and stored in a registered system variable.
5. **Preview before commit** whenever the operation is computable in < 50 ms; otherwise the simplified preview.
6. **One undo step**, atomic on failure.
7. **No tool may silently change the model on invalid input.**
8. **Every tool has ≥ 2 automated tests** (one normal, one failure case) plus an undo-hash test.

---

## 20. GLOBAL ACCEPTANCE TESTS FOR THIS VOLUME

| # | Test | Pass |
|---|---|---|
| G1 | Script every command with valid input → expected objects | 100% |
| G2 | Every command: invalid input at each prompt → error code, no model change | 100% |
| G3 | Every modifying command: undo restores exact prior state (document hash) | 100% |
| G4 | Esc at each prompt cancels without residue (no temp geometry, no highlights) | 100% |
| G5 | Pickfirst on/off behaves per tool flags | 100% |
| G6 | Locked/frozen/xref objects excluded with correct notices | 100% |
| G7 | Command-line, dynamic input and API produce identical results | 100% |
| G8 | Repeat last command (Enter/Space/right-click) works for every tool | 100% |
| G9 | Preview never modifies the document (hash unchanged during preview) | 100% |
| G10 | Prompt strings exist for every supported locale (fallback to English only if flagged) | 100% |

---

## 21. COPILOT INSTRUCTIONS ADDENDUM (Volume 4)
*(Append to `.github/copilot-instructions.md`)*
```markdown
## Volume 4 — tool interaction rules
- Authoritative: docs/SPEC4.md. Implement each tool exactly as its entry states: prompt order, options, defaults, preview, errors, undo, tests.
- Use the shared services: PointResolver (§1.3), SelectionLoop (§1.6), OptionParser (§1.7), ErrorCodes (§1.9), DefaultsStore (§1.11). Do not write per-tool picking or parsing code.
- Previews use the overlay only; never mutate the document before commit.
- Each command = one transaction; on error roll back and re-prompt the same step.
- Write tests from each entry's T: lines plus G1–G10 generic tests.
- If an entry is marked ▲ or listed in §18, do not guess: add the missing details to docs/SPEC4.md in the §1.13 template first, then implement.
- Never claim a tool is complete unless its tests pass; list failing tests instead.
```

*End of Volume 4 — Tool Interaction Behavior Specification v1.0*
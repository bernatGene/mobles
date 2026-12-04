# Definition

There are three type of materials, each with its own thickness. The assembly can be
constructed entirely from planar cuts on boards of the three materials.

Each part starts as a rectangular board in the XY, XZ or YZ plane, with its material's
thickness perpendicular to it. Axes follow the final orientation: x depth, y up,
z along the wall. Coordinates are board-local: zero is the wall-side, bottom or
start-side edge respectively. All cuts go through the full thickness unless stated otherwise.

The design is parameterized by several variables which should be editable.

Touching faces are assumed joined. Hinges, rails, handles and joinery details not
covered under Joinery are deferred; assume hardware fits the specified clearances and
tolerances.

Every part is machined from a single face: rabbets, blind holes and through holes all
enter from the same face. Holes in edges are the exception; they are drilled by hand.

# Variables

Unless otherwise stated values are always mm. Currently they are placeholders.

- H: height = 950
- D: depth = 300
- L: length = 999
- T1: thickness material 1 = 30
- T2: thickness material 2 = 19
- T3: thickness material 3 = 6
- Ts: thickness skirting board = 20
- R: rounding radius = 20
- Hs: height skirting board = 90
- Hl: height of the bottom board (underside) = 190
- Hw: wall between the leg opening and the bottom board = 5
- Dl: depth of legs = 40
- Hd: drawer row height = 100
- Oh: overhang = 10
- Dtol: door and drawer-front tolerance = 3
- Rc: drawer rail clearance per side = 13
- Rb: back rabbet depth in x = 8
- Rz: rabbet width, the land the screws go into = 14
- Rr: router bit radius = 4
- Lp: overlap of the lower drawer fronts on the middle board = 15
- Cm: clearance between the drawer bodies and the middle and top boards = 5
- Fo: height of the upper drawer bodies above the bottom of their fronts = 4
- Ddb: drawer body depth, excluding the front = 250

## Derived dimensions

- Wdf: drawer-front width = (L - 2*T1 - 3*Dtol)/2
- Wdb: drawer-body outside width = (L - 3*T1)/2 - 2*Rc
- Hf: drawer-front height = Hd - Dtol
- Hb: drawer-body height = Hd - T2 - Cm - Fo
- Ym: middle board top = H - T1 - 2*Hd + Lp
- Hc: center panel height = H - T1 - T2 - Ym
- Hdoor: door height = Ym - Lp - Hl - 2*Dtol
- Hback: back panel height = H - T1 - Hl
- Wback: back panel width = L - 2*(T1 - Rz)
- Cb: back panel chamfer = Rz + Rr

# Parts

## Side board

- count = 2
- thick = T1

### Main board

- side y = H - T1
- side x = D

### Cuts

1. Leg opening: remove rectangle x=Dl…(D-Dl), y=0…(Hl-Hw).
   - Round the two upper corners of the opening to radius R:
     (Dl, Hl-Hw) and (D-Dl, Hl-Hw), in (x, y) coordinates.
   - Rounding leaves material at these corners within the rectangle.

2. Skirting notch: remove rectangle x=0…Ts, y=0…(Hs+Rr).
   - Round its inner corner (Ts, Hs+Rr) to radius Rr, the router bit radius.
   - Rounding leaves material at this corner within the rectangle.
   - The fillet sits above Hs, so the notch's vertical edge is straight for the full Hs
     and a Ts × Hs skirting board still fits. The Rr gap above the skirting is at the
     wall side and hidden.

### Rabbets

1. Back panel: rectangle x=0…Rb, y=Hl…(H-T1).
   - Depth Rz into the inward-facing face, leaving T1 - Rz at the outer face.
   - Open at the back edge and the top; it stops at the bottom board's underside, where
     the router leaves radius Rr.

## Bottom, middle and top boards

- count = 1 each
- thick = T1 (bottom and middle), T2 (top)
- side x = D - T2 - Rb
- side z = L - 2*T1
- Between the side boards, from x = Rb to D - T2: the back edge meets the back panel,
  the front edge is set back T2 so doors and drawer fronts close against it.
- Underside at y = Hl (bottom), Ym - T1 (middle), H - T1 - T2 (top).
- No cuts.

The middle board's front edge takes the lower drawer fronts on its upper Lp and the doors
on the rest, less Dtol. The top board's front edge takes the upper drawer fronts.

## Top Desk

- thick = T1
- side x = D + Oh
- side z = L + 2 * Oh
- Round the two outer corners (D+Oh, 0) and (D+Oh, L+2*Oh),
  in (x, z) coordinates, to radius R.

## Center panel

- count = 1
- thick = T1
- side y = Hc, from the middle board's top to the top board's underside
- side x = D - T2 - Rb, from x = Rb
- No cuts.

## Back panel

- count = 1
- thick = T3
- side y = Hback, from y = Hl
- side z = Wback, from z = T1 - Rz
- At x = Rb - T3…Rb, in the side boards' rabbets, against the back edges of the
  horizontal boards and the center panel.
- Chamfer the two bottom corners Cb × 45°, so they clear the rounded ends of the rabbets.

## Door

- count = 2
- thick = T2
- side y = Hdoor
- side z = Wdf
- Inset beneath the drawers, hinged on the side boards.
- Covers the bottom board's front edge and closes against the middle board's. Gap Dtol at
  each side board, between the doors, above the bottom board's underside and below the
  drawer fronts.

## Drawers

Four identical drawers, arranged in two columns and two rows. Left is the
z-start column; right is the z-end column. All four fronts are the same size and cover the
rail clearances and half the center panel. Gaps are Dtol at the side boards, between
columns, below the desk, between rows and above the doors.

- Upper fronts: from H - T1 - Hd to H - T1 - Dtol. They lip up over the top board, and
  their bodies sit Fo above the bottom edge of the front, Cm below the top board.
- Lower fronts: from H - T1 - 2*Hd to H - T1 - Hd - Dtol. They lip down Lp over the middle
  board. They are the same part as the upper fronts mounted upside down, so their bodies
  sit with the front screws Fo + Hb/2 below the front's top edge: T2 - Dtol - Lp + Cm above
  the middle board, which requires Lp ≤ T2 - Dtol.
- Bodies are Dtol + 2*Fo apart vertically.

Each body is a four-sided box: the back and the sub-front fit between the sides, flush
with their rear and front ends, and sit on the bottom. The bottom runs the full length of
the sides in their rabbets, so it fills them end to end and only its edge shows at the
back. The front is
screwed onto the sub-front from inside the box. The body has clearance Rc per side for
rails and starts at the front's inner face, x = D - T2, running Ddb toward the wall.

### Front panel

- count = 4
- thick = T2
- side y = Hf
- side z = Wdf
- No cuts.

### Side panel

- count = 8 (2 per drawer)
- thick = T2
- side y = Hb
- side x = Ddb

#### Rabbets

1. Bottom panel: rectangle x=0…Ddb, y=0…T3.
   - Depth Rz into the inward-facing face.

### Sub-front and back panels

- count = 4 each
- thick = T2
- side y = Hb - T3, from y = T3
- side z = Wdb - 2*T2
- No cuts.

### Bottom panel

- count = 4
- thick = T3
- side x = Ddb
- side z = Wdb - 2*T2 + 2*Rz

# Joinery

Glued dowels join the side boards to the horizontal boards, so the carcass is not knock-down. Everything else is screwed with Ø4 screws through countersunk clearance holes, except the desk's wafer heads in plain holes.
Pilot holes for screws into edges are drilled through the clearance holes at assembly.
Drawer boxes are glued; the fronts are screwed on.

## Glued dowels: side board ↔ bottom, middle and top boards

- count = 6 joints, 5 dowels each, glued both sides
- The board's end edge butts into the side's inner face.
- Hardware: [hardware/dowel.md](hardware/dowel.md). Dowels centred in the board's thickness.

### Positions

In x along the board, with d = D - T2 - Rb its depth and x = 0 at its back edge:

- Dowels from x = 40 to d - 40, evenly spaced at most 50 apart.

## Screws

- Hardware: [hardware/screw.md](hardware/screw.md). Sbd through, Skd × Ska countersink on
  the entry face.
- Desk ↔ top board: 4 wafer-head screws up through the top board, stopping inside the desk, at
  (60, 60), (d - 60, 60), (60, Lt - 60), (d - 60, Lt - 60) on the top board, Lt = L - 2*T1.
  Plain Sbd through holes, the heads on the underside. Spd × Spf blind pilots in the desk's
  underside at the same positions.
- Middle board ↔ center panel: 2 screws up through the middle board into the panel's bottom
  edge, at x = 80, d - 80, centred in T1.
- Top board ↔ center panel: 2 screws down through the top board into the panel's top edge,
  at x = 80, d - 80, centred in T1, countersunk on the top face, hidden under the desk.
- Back panel: screwed from the wall side, at most Ss apart, into the side boards' rabbet
  lands (centred in Rz), the back edges of the bottom, middle and top boards (centred in
  their thickness) and the center panel's back edge.
- Drawer bottoms: screwed up into the sides' rabbet lands, centred in Rz, and into the
  bottom edges of the back and sub-front, centred in T2; at most Ss apart, starting 40
  from the ends.
- Drawer fronts: 4 screws from inside the box through countersunk Sbd holes in the
  sub-front, ±15 from the body's middle height (Hb/2 from its bottom) and 60 from each end of the sub-front, into Spd × Spf pilots in
  the front's inner face. All holes are CNC-machined, so the front is positioned by them.
- Knobs: one Spd × Spf blind pilot from the inner face, at the centre of each drawer front
  and 35 from the free edge, 55 below the top of each door. Blind so the show face doesn't
  chip; drilled out at assembly from the inner face, with a backer on the show face, to suit
  the knob.

## Drawer boxes

- Back ↔ side and sub-front ↔ side: 2 glued dowels per joint, into the back's or
  sub-front's end edge (Wh), centred in T2, and the side's inner face (Wf).
- count = 4 drawers × 8 dowels, Ø8 × 30, glued both sides.
- Hardware: [hardware/dowel.md](hardware/dowel.md).

### Positions

Dowels ±20 from the middle height of the back and sub-front.

## Hinges

- count = 2 doors × 2 hinges
- Cup in the door's back face, mounting plate on the side board's inner face. The door is
  inset, so the plate screw line is Hpx behind the door's back face: x = D - T2 - Hpx.
- Hardware: [hardware/hinge.md](hardware/hinge.md). Only the cup and screw pilot holes
  are drilled.

### Positions

Cups at Hce from the door's hinge edge, Hy from its top and bottom edges. Wing pilots
Hss apart vertically, Hsx from the cup centre toward the door's middle. Plate pilots
Hps apart vertically, centred on the cup height.

## Drawer rails

- count = 4 pairs, side-mount, in the Rc clearance on each side of the drawer body.
- Hardware: [hardware/drawer-rail.md](hardware/drawer-rail.md).
- Both members' front ends flush with the drawer body's front, x = D - T2, closed.
- Rail centreline Ry from the middle of the drawer side (centred).
- Drawer pilots at Rd from the front, snapped down to whole millimetres, through the side
  from its inner face.
- Cabinet pilots at Rk from the front: blind in the side boards' inner faces; through the
  center panel from its left face. The right column's center-panel rail uses the slots
  Rks behind the round holes, so the two columns' pilots don't coincide.

## Holes per board

Variables from the hardware files. All holes are blind unless stated. "Centred" holes
snap down to whole millimetres, so drawings avoid half-millimetre coordinates.

- Side board, inner face: 15 × Wd × Wh dowel holes,
  4 × Hpd × Hph hinge plate pilots, 6 × Rpd × Rph rail pilots.
- Bottom and middle boards: end edges 10 × Wd × Wh dowel holes. Middle board also 2
  countersunk Sbd through holes.
- Top board: top face 4 Sbd through holes and 2 countersunk Sbd through holes; end edges
  10 × Wd × Wh dowel holes.
- Desk, underside: 4 × Spd × Spf screw pilots.
- Center panel: left face 12 × Rpd through rail pilots.
- Back panel, wall side: countersunk Sbd through holes.
- Door, back face: 2 × Hcd × Hch hinge cups, 4 × Hpd × Hph wing pilots, 1 × Spd × Spf knob pilot.
- Drawer front, inner face: 4 × Spd × Spf pilots, 1 × Spd × Spf knob pilot at the centre.
- Drawer side, inner face: 4 × Wd × Wf dowel holes, 3 × Rpd through rail pilots.
- Drawer sub-front: inner face 4 countersunk Sbd through holes; end edges 4 × Wd × Wh dowel holes.
- Drawer back, end edges: 4 × Wd × Wh dowel holes.
- Drawer bottom, underside: countersunk Sbd through holes.

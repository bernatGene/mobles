# Screw

Ø4 chipboard screws: countersunk in two lengths, plus a wafer head for the desk. One
clearance hole and one countersink everywhere but the desk holes, which are plain; pilots
in edges are drilled at assembly through the clearance hole.

## Interface

Everything downstream depends only on these. Changing the product means updating these
values and checking the constraints.

- Sd: screw diameter = 4
- Sbd: clearance hole diameter = 4.5
- Skd: countersink diameter = 9
- Ska: countersink angle = 90
- Shd: countersunk head diameter = 8
- Swd: wafer head diameter = 10
- Swh: wafer head height = 2.5
- Spd: pilot hole diameter = 3, for T1 plywood and T2 MDF alike
- Spf: pilot depth in the drawer front's inner face = 11.5, same as the hinge and rail pilots
- Ss: maximum spacing along a joint = 200

Types, counts at the default parameters:

- 4 × 30 countersunk, 86:
  - back panel, 30: T3 + 24 into the side boards' rabbet lands and the board edges
  - drawer bottoms, 40: T3 + 24 into the sides' rabbet lands and the back and sub-front edges
  - drawer fronts, 16: T2 + 11 into the front
- 4 × 50 countersunk, 4: center panel, T1 + 20 into its bottom edge from the middle board,
  T2 + 31 into its top edge from the top board.
- 4 × 35 wafer head, 4: desk, T2 + 16 into the desk, through plain Sbd holes; the head sits
  on the top board's underside.

Drawer rails and hinges use their own screws: see [drawer-rail.md](drawer-rail.md) (Ø4 pan
head × 12, 48) and [hinge.md](hinge.md).

Constraints:

- Countersink depth (Skd - Sbd)/2 = 2.25 ≤ T3 - 3
- Desk: 35 - T2 ≤ T1 - 3, so the screw stops inside the desk; its pilots are drilled at
  assembly through the top board's clearance holes
- Desk: Swh ≤ Cm - 2, so the heads clear the upper drawer bodies
- Drawer fronts: 30 - T2 ≤ Spf ≤ T2 - 4
- Drawer bottoms: 30 + Rpd/2 + 2 ≤ Hb/2, so the screws in the sides stop below the rail pilots;
  in the sub-front they pass 20 from the front screws at the default parameters
- Rz ≥ 2 × Sd + 4, so a screw centred in the rabbet land leaves wood on both sides

## Shape

Modelled as coaxial cylinders, Ø × length: countersunk head Ø8 × 2 from the entry face
inward, wafer head Ø10 × 2.5 outside the entry face, shank Ø4 × screw length.

## Product

Not chosen yet. Countersunk: any Ø4 Torx or Pozidriv chipboard screw with a 90° head of
about Ø8 (e.g. SPAX or Reisser). Wafer: any Ø4 × 35 wafer-head (cabeza extraplana) chipboard
screw with a head of about Ø10 × 2.5. Check the head against Shd, Swd and Swh.

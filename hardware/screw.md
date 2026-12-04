# Screw

Ø4 chipboard screws: countersunk in four lengths, plus pan-head ones for the drawer
fronts. One clearance hole and one countersink everywhere else; pilots in edges are drilled at assembly through the clearance hole.

## Interface

Everything downstream depends only on these. Changing the product means updating these
values and checking the constraints.

- Sd: screw diameter = 4
- Sbd: clearance hole diameter = 4.5
- Sad: oversized hole in the drawer sub-fronts, for aligning the fronts = 8 (the dowel bit)
- Skd: countersink diameter = 9
- Ska: countersink angle = 90
- Shd: head diameter = 8
- Spd: pilot hole diameter = 3
- Spf: pilot depth in the drawer front's inner face = 11.5, same as the hinge and rail pilots
- Ss: maximum spacing along a joint = 200

Lengths:

- 4 × 16: drawer bottoms, T3 + 10 into the rabbet land.
- 4 × 25: back panel, T3 + 19 into the side boards and board edges.
- 4 × 35: desk, T2 + 16 into the desk.
- 4 × 50: center panel, T1 + 20 into its bottom edge from the middle board, T2 + 31 into
  its top edge from the top board.
- 4 × 30 pan head with washer: drawer fronts, T2 + 11 into the front. 16 needed.

Constraints:

- Countersink depth (Skd - Sbd)/2 = 2.25 ≤ T3 - 3
- Desk: 35 - T2 ≤ T1 - 3, so the screw stops inside the desk; its pilots are drilled at
  assembly through the top board's clearance holes
- Drawer fronts: 30 - T2 ≤ Spf ≤ T2 - 4; the washer must cover Sad
- Rz ≥ 2 × Sd + 4, so a screw centred in the rabbet land leaves wood on both sides

## Shape

Modelled as coaxial cylinders, Ø × length: head Ø8 × 2, shank Ø4 × screw length, from
the entry face inward.

## Product

Not chosen yet. Any Ø4 Pozidriv countersunk chipboard screw; counts follow the hole tables.

import { dimensions, drawerBodyY, type Params, type V3 } from './model';
import { m } from './paraglide/messages.js';

export const cam = { Cbd: 12, Cbh: 10.5, Cb: 28, Ca: 7, Ced: 8, Ceh: 28, Cnd: 10, Cnh: 12 };
export const dowel = { Wd: 8, Wh: 21, Wf: 11 };
export const screw = { Sd: 4, Sbd: 4.5, Sad: 8, Skd: 9, Ska: 90, Shd: 8, Spd: 3, Spf: 11, Ss: 200 };
export const hinge = { Hcd: 35, Hch: 11.5, Hce: 23, Hy: 80, Hwl: 65, Hss: 52, Hsx: 9, Hml: 54, Hps: 32, Hpx: 37, Hpd: 3, Hph: 11 };
export const rail = { Rl: 250, Rh: 45, Rt: 12.7, Rk: [35, 67, 163], Rd: [24.5, 120.5, 216.5], Ry: 0, Rks: 12, Rpd: 3, Rph: 11 };

export type Axis = 0 | 1 | 2;
// `angle` makes a countersink: `diameter` at the entry, narrowing at that included angle over `depth`.
export type Hole = { part: string; at: V3; axis: Axis; dir: number; diameter: number; depth: number; label: string; angle?: number };
export type Kind = keyof typeof shapes;
export type Segment = { diameter: number; from: number; to: number };
export type JointItem = { part: string; kind: Kind; at: V3; axis: Axis; dir: number; length?: number };

// Coaxial cylinders, positioned along the item's direction from its reference point.
export const shapes = {
  cam: [{ diameter: 11.8, from: 0, to: 9.6 }],
  camNut: [{ diameter: 10.8, from: 0, to: 10.5 }],
  camBolt: [
    { diameter: 6, from: -8, to: 0 }, { diameter: 8, from: 0, to: 22 },
    { diameter: 5, from: 22, to: 24 }, { diameter: 7, from: 24, to: 27 },
  ],
  dowel: [{ diameter: 8, from: -20, to: 20 }],
  drawerDowel: [{ diameter: 8, from: -20, to: 10 }],
  screw: [{ diameter: screw.Shd, from: 0, to: 2 }, { diameter: screw.Sd, from: 0, to: 30 }],
} satisfies Record<string, Segment[]>;

export const segments = (item: JointItem): Segment[] => item.kind === 'screw' && item.length
  ? [shapes.screw[0], { ...shapes.screw[1], to: item.length }]
  : shapes[item.kind];

export const kindNames = (): Record<Kind, string> => ({
  cam: m.hw_cam(), camNut: m.hw_cam_nut(), camBolt: m.hw_cam_bolt(),
  dowel: m.hw_dowel(), drawerDowel: m.hw_dowel(), screw: m.hw_screw(),
});

// Whole-millimetre points from a to b, at most `step` apart.
const spread = (a: number, b: number, step = screw.Ss) => {
  const n = Math.max(1, Math.ceil((b - a) / step));
  return Array.from({ length: n + 1 }, (_, i) => Math.round(a + (b - a) * i / n));
};

export function makeJoinery(p: Params) {
  const { H, D, L, T1, T2, T3, Hl, Rb, Rz, Rc, Dtol, Ddb } = p;
  const { Wdb, bodyHeight: h, doorHeight, middleTop } = dimensions(p);
  const holes: Hole[] = [];
  const items: JointItem[] = [];
  const hole = (part: string, at: V3, axis: Axis, dir: number, diameter: number, depth: number, label: string, angle?: number) =>
    holes.push({ part, at, axis, dir, diameter, depth, label, ...angle ? { angle } : {} });
  const item = (part: string, kind: Kind, at: V3, axis: Axis, dir: number, length?: number) =>
    items.push({ part, kind, at, axis, dir, ...length ? { length } : {} });
  // Centred holes snap to whole millimetres; half a millimetre off-centre keeps the hardware constraints.
  const half = (size: number) => Math.floor(size / 2);
  const top = H - T1;
  const b = (L - T1) / 2;
  const depth = D - T2 - Rb;

  // Countersunk clearance hole through `thickness`, entering at `at` along `dir`, and its screw.
  const screwed = (part: string, at: V3, axis: Axis, dir: number, thickness: number, length: number) => {
    hole(part, at, axis, dir, screw.Skd, (screw.Skd - screw.Sbd) / 2 / Math.tan(screw.Ska * Math.PI / 360), m.hole_countersink(), screw.Ska);
    hole(part, at, axis, dir, screw.Sbd, thickness, m.hole_screw());
    item(part, 'screw', at, axis, dir, length);
  };

  // Cam locks between the side boards and the horizontal boards, cams in each board's underside.
  for (const [board, y0, t] of [['bottom-board', Hl, T1], ['middle-board', middleTop - T1, T1], ['top-board', top - T2, T2]] as const) {
    const boltY = y0 + cam.Ca;
    for (const right of [false, true]) {
      const side = right ? 'side-right' : 'side-left';
      const z = right ? L - T1 : T1;
      const into = right ? -1 : 1;
      for (const x of [Rb + 80, Rb + depth - 80]) {
        const camAt: V3 = [x, y0, z + into * cam.Cb];
        hole(board, camAt, 1, 1, cam.Cbd, cam.Cbh, m.hole_cam());
        hole(board, [x, boltY, z], 2, into, cam.Ced, cam.Ceh, m.hole_cam_edge());
        hole(side, [x, boltY, z], 2, -into, cam.Cnd, cam.Cnh, m.hole_cam_nut());
        item(board, 'cam', camAt, 1, 1);
        item(side, 'camNut', [x, boltY, z], 2, -into);
        item(side, 'camBolt', [x, boltY, z], 2, into);
      }
      for (const x of [Rb + 40, Rb + Math.round(depth / 2), Rb + depth - 40]) {
        const at: V3 = [x, y0 + half(t), z];
        hole(board, at, 2, into, dowel.Wd, dowel.Wh, m.hole_dowel());
        hole(side, at, 2, -into, dowel.Wd, dowel.Wh, m.hole_dowel());
        item(board, 'dowel', at, 2, into);
      }
    }
  }

  // Center panel: cams in its left face, bolts into the top board's underside; screwed up from the middle board.
  for (const x of [Rb + 80, Rb + depth - 80]) {
    const camAt: V3 = [x, top - T2 - cam.Cb, b];
    const boltAt: V3 = [x, top - T2, b + cam.Ca];
    hole('center', camAt, 2, 1, cam.Cbd, cam.Cbh, m.hole_cam());
    hole('center', boltAt, 1, -1, cam.Ced, cam.Ceh, m.hole_cam_edge());
    hole('top-board', boltAt, 1, 1, cam.Cnd, cam.Cnh, m.hole_cam_nut());
    item('center', 'cam', camAt, 2, 1);
    item('top-board', 'camNut', boltAt, 1, 1);
    item('top-board', 'camBolt', boltAt, 1, -1);
    screwed('middle-board', [x, middleTop - T1, b + half(T1)], 1, 1, T1, 50);
  }

  // Desk: screwed up through the top board, stopping inside the desk; pilots drilled at assembly.
  for (const x of [Rb + 60, Rb + depth - 60]) {
    for (const z of [T1 + 60, L - T1 - 60]) {
      screwed('top-board', [x, top - T2, z], 1, 1, T2, 35);
    }
  }

  // Back panel, screwed from the wall side into the rabbet shoulders and the boards' back edges.
  const backScrew = (y: number, z: number) => screwed('back', [Rb - T3, y, z], 0, 1, T3, 25);
  for (const z of [T1 - Rz / 2, L - T1 + Rz / 2]) for (const y of spread(Hl + 40, top - 40)) backScrew(y, z);
  for (const y of [Hl + half(T1), middleTop - T1 + half(T1), top - T2 + half(T2)]) {
    for (const z of spread(T1 + 40, L - T1 - 40)) backScrew(y, z);
  }
  for (const y of spread(middleTop + 30, top - T2 - 30)) backScrew(y, b + half(T1));

  // Cup in the door's back face, mounting plate on the side board's inner face, 37 behind the inset door.
  for (const right of [false, true]) {
    const door = right ? 'door-right' : 'door-left';
    const inward = right ? -1 : 1;
    const cupZ = (right ? L - T1 - Dtol : T1 + Dtol) + inward * hinge.Hce;
    for (const y of [Hl + Dtol + hinge.Hy, Hl + Dtol + doorHeight - hinge.Hy]) {
      hole(door, [D - T2, y, cupZ], 0, 1, hinge.Hcd, hinge.Hch, m.hole_hinge_cup());
      for (const dy of [-1, 1]) {
        hole(door, [D - T2, y + dy * hinge.Hss / 2, cupZ + inward * hinge.Hsx], 0, 1, hinge.Hpd, hinge.Hph, m.hole_pilot());
        hole(right ? 'side-right' : 'side-left', [D - T2 - hinge.Hpx, y + dy * hinge.Hps / 2, right ? L - T1 : T1], 2, -inward,
          hinge.Hpd, hinge.Hph, m.hole_pilot());
      }
    }
  }

  // Glued Ø8 × 30: Wh into the edge board, Wf into the face board.
  const glued = (edgePart: string, facePart: string, at: V3, axis: Axis, dir: number) => {
    hole(edgePart, at, axis, -dir, dowel.Wd, dowel.Wh, m.hole_dowel());
    hole(facePart, at, axis, dir, dowel.Wd, dowel.Wf, m.hole_dowel());
    item(edgePart, 'drawerDowel', at, axis, dir);
  };
  const frontX = D - T2;
  const bodyX = frontX - Ddb;
  for (let column = 0; column < 2; column++) {
    const bodyZ = (column ? (L + T1) / 2 : T1) + Rc;
    for (let row = 0; row < 2; row++) {
      const id = `drawer-${column ? 'right' : 'left'}-${row ? 'lower' : 'upper'}`;
      const y = drawerBodyY(p, row);
      const walls = column ? ['center', 'side-right'] : ['side-left', 'center'];
      for (const index of [0, 1]) {
        const railY = y + half(h) + rail.Ry;
        // The right column's center rail uses its slots, Rks behind the round holes, so both columns' pilots go through the center panel apart.
        const slot = column && !index ? rail.Rks : 0;
        const outer = bodyZ + (index ? Wdb : 0);
        const out = index ? 1 : -1;
        // Drawer pilots go through the side from its inner face, snapped to whole millimetres toward the back.
        for (const d of rail.Rd) hole(`${id}-side-${index}`, [Math.floor(frontX - d), railY, outer - out * T2], 2, out, rail.Rpd, T2, m.hole_pilot());
        for (const k of rail.Rk) {
          const x = frontX - k - slot;
          if (walls[index] === 'center') hole('center', [x, railY, b], 2, 1, rail.Rpd, T1, m.hole_pilot());
          else hole(walls[index], [x, railY, outer + out * Rc], 2, out, rail.Rpd, rail.Rph, m.hole_pilot());
        }
      }
      const wallY = y + T3 + half(h - T3);
      for (const dy of [-20, 20]) {
        for (const index of [0, 1]) {
          const sideZ = bodyZ + (index ? Wdb - T2 : T2);
          glued(`${id}-back`, `${id}-side-${index}`, [bodyX + half(T2), wallY + dy, sideZ], 2, index ? 1 : -1);
          glued(`${id}-sub-front`, `${id}-side-${index}`, [frontX - T2 + half(T2), wallY + dy, sideZ], 2, index ? 1 : -1);
        }
      }
      // Front screwed on from inside the box; the oversized holes let it be aligned after the rails are fitted.
      const screwY = y + half(h);
      for (const dy of [-15, 15]) {
        for (const z of [bodyZ + T2 + 60, bodyZ + Wdb - T2 - 60]) {
          const at: V3 = [frontX - T2, screwY + dy, z];
          hole(`${id}-sub-front`, at, 0, 1, screw.Sad, T2, m.hole_screw());
          hole(`${id}-front`, [frontX, screwY + dy, z], 0, 1, screw.Spd, screw.Spf, m.hole_pilot());
          item(`${id}-sub-front`, 'screw', at, 0, 1, 30);
        }
      }
      // Bottom screwed up into the side rabbets and the bottom edges of the back and sub-front, which sit on it.
      const bottom = `${id}-bottom`;
      for (const z of [bodyZ + T2 - Rz / 2, bodyZ + Wdb - T2 + Rz / 2]) {
        for (const x of spread(40, Ddb - 40)) screwed(bottom, [bodyX + x, y, z], 1, 1, T3, 16);
      }
      for (const x of [bodyX + half(T2), frontX - T2 + half(T2)]) {
        for (const z of spread(40, Wdb - 2 * T2 - 40)) screwed(bottom, [x, y, bodyZ + T2 + z], 1, 1, T3, 16);
      }
    }
  }

  return { holes, items };
}

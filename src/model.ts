import { m } from './paraglide/messages.js';
import { makeJoinery, rail, type Hole } from './joinery';

export type V3 = [number, number, number];
export type V2 = [number, number];
// A loop vertex. `bulge` makes the edge to the next vertex an arc, as in DXF: tan(included angle / 4), positive counter-clockwise.
export type Vertex = [x: number, y: number, bulge?: number];
export const defaults = {
  H: 950, D: 300, L: 999, T1: 30, T2: 19, T3: 6, Ts: 20,
  R: 20, Hs: 90, Hl: 190, Hw: 5, Dl: 40, Hd: 100, Oh: 10,
  Dtol: 3, Rc: 13, Rb: 8, Rz: 14, Rr: 4, Lp: 15, Cm: 5, Fo: 4, Ddb: 250,
};
export type Params = typeof defaults;
export const parameterLabels: Record<keyof Params, string> = {
  H: m.param_H(), D: m.param_D(), L: m.param_L(),
  T1: m.param_T1(), T2: m.param_T2(), T3: m.param_T3(),
  Ts: m.param_Ts(), R: m.param_R(),
  Hs: m.param_Hs(), Hl: m.param_Hl(), Hw: m.param_Hw(), Dl: m.param_Dl(),
  Hd: m.param_Hd(), Oh: m.param_Oh(), Dtol: m.param_Dtol(), Rc: m.param_Rc(),
  Rb: m.param_Rb(), Rz: m.param_Rz(), Rr: m.param_Rr(), Lp: m.param_Lp(),
  Cm: m.param_Cm(), Fo: m.param_Fo(), Ddb: m.param_Ddb(),
};
export const categories = {
  frame: m.category_frame(), backs: m.category_backs(), doors: m.category_doors(),
  fronts: m.category_fronts(), sides: m.category_sides(),
  subFronts: m.category_sub_fronts(), drawerBacks: m.category_drawer_backs(), bottoms: m.category_bottoms(),
};
export type Category = keyof typeof categories;
// `radius` is what the router leaves at a groove's inner corners.
export type Cut = { min: V3; max: V3; label: string; groove?: boolean; radius?: number };
export type Part = {
  id: string; name: string; category: Category; material: 'T1' | 'T2' | 'T3';
  size: V3; origin: V3; cuts: Cut[]; explode: V3;
  // Outline in the board's plane: (x, z) for 'xz', (y, z) for 'yz'.
  profile?: { plane: 'xz' | 'yz'; points: Vertex[] };
  profileCuts?: { label: string; points: Vertex[] }[];
  holes?: Hole[];
  motion?: string;
  note?: string;
};

export function dimensions(p: Params) {
  const top = p.H - p.T1;
  const middleTop = top - 2 * p.Hd + p.Lp;
  return {
    Wdf: (p.L - 2 * p.T1 - 3 * p.Dtol) / 2,
    Wdb: (p.L - 3 * p.T1) / 2 - 2 * p.Rc,
    drawerHeight: p.Hd - p.Dtol,
    bodyHeight: p.Hd - p.T2 - p.Cm - p.Fo,
    middleTop,
    centerHeight: top - p.T2 - middleTop,
    doorHeight: middleTop - p.Lp - p.Hl - 2 * p.Dtol,
    backHeight: top - p.Hl,
    backWidth: p.L - 2 * (p.T1 - p.Rz),
    backChamfer: p.Rz + p.Rr,
  };
}

export function validate(p: Params): string[] {
  const errors: string[] = [];
  for (const key of Object.keys(defaults) as (keyof Params)[]) {
    if (!Number.isFinite(p[key]) || p[key] < 0) errors.push(m.error_number({ key }));
  }
  if (errors.length) return errors;
  const d = dimensions(p);
  if (Math.min(p.T1, p.T2, p.T3, p.Hd, p.Dl, p.Rb, p.Rz, p.Ddb) <= 0) errors.push(m.error_positive());
  if (p.T3 > p.Rb || p.Rz >= p.T2 || d.backChamfer >= Math.min(d.backHeight, d.backWidth) / 2) errors.push(m.error_rabbet());
  if (p.Hs + p.Rr > p.Hl || p.Ts >= p.Dl || p.Rr > p.Ts) errors.push(m.error_skirting());
  if (p.R > p.Hl - p.Hw || 2 * p.R >= p.D - 2 * p.Dl) errors.push(m.error_leg_radius());
  if (2 * p.R > Math.min(p.D + p.Oh, p.L + 2 * p.Oh)) errors.push(m.error_desk_radius());
  if (d.doorHeight <= 0 || d.centerHeight <= 0 || d.bodyHeight <= 2 * p.T3) errors.push(m.error_height());
  if (p.Lp <= 0 || p.Lp + p.Dtol >= p.T1) errors.push(m.error_middle_board());
  if (drawerBodyY(p, 1) < d.middleTop + p.Cm) errors.push(m.error_lower_drawer());
  if (d.bodyHeight < rail.Rh + 2 * Math.abs(rail.Ry)) errors.push(m.error_rail_height({ min: rail.Rh + 2 * Math.abs(rail.Ry) }));
  if (p.Ddb < rail.Rl || p.Ddb > p.D - p.T2 - p.Rb) errors.push(m.error_drawer_depth({ min: rail.Rl }));
  if (d.Wdb <= 2 * p.T2 + 120 || p.Ddb <= 2 * p.T2) errors.push(m.error_drawer_space());
  if (p.Rc < p.Dtol || d.Wdf < d.Wdb + p.Rc - p.Dtol) errors.push(m.error_drawer_fit());
  return errors;
}

function arc(cx: number, cy: number, r: number, start: number, end: number): Vertex[] {
  return [[cx + r * Math.cos(start), cy + r * Math.sin(start), Math.tan((end - start) / 4)], [cx + r * Math.cos(end), cy + r * Math.sin(end)]];
}

// Polygon with every arc split into 24 segments.
export function flatten(loop: Vertex[]): V2[] {
  return loop.flatMap(([x, y, bulge], i): V2[] => {
    if (!bulge) return [[x, y]];
    const [qx, qy] = loop[(i + 1) % loop.length];
    const [dx, dy] = [qx - x, qy - y];
    const angle = 4 * Math.atan(bulge);
    const offset = 0.5 / Math.tan(angle / 2);
    const [cx, cy] = [x + dx / 2 - dy * offset, y + dy / 2 + dx * offset];
    const [r, start] = [Math.hypot(x - cx, y - cy), Math.atan2(y - cy, x - cx)];
    return Array.from({ length: 24 }, (_, k): V2 => [cx + r * Math.cos(start + angle * k / 24), cy + r * Math.sin(start + angle * k / 24)]);
  });
}

export function makeParts(p: Params): Part[] {
  const errors = validate(p);
  if (errors.length) throw new Error(errors.join('\n'));
  const { H, D, L, T1, T2, T3, Ts, R, Hs, Hl, Hw, Dl, Hd, Oh, Dtol, Rc, Rb, Rz, Rr, Ddb } = p;
  const { Wdf, Wdb, drawerHeight, bodyHeight: h, middleTop, centerHeight, doorHeight, backHeight, backWidth, backChamfer: c } = dimensions(p);
  const parts: Part[] = [];
  const top = H - T1;
  const b = (L - T1) / 2;
  const depth = D - T2 - Rb;
  const cut = (min: V3, max: V3, label: string, groove = false): Cut => ({ min, max, label, groove, ...groove ? { radius: Rr } : {} });
  const notch: Vertex[] = [[0, 0], [Ts, 0], ...arc(Ts - Rr, Hs, Rr, 0, Math.PI / 2), [0, Hs + Rr]];
  const opening: Vertex[] = [
    [Dl, 0], [D - Dl, 0],
    ...arc(D - Dl - R, Hl - Hw - R, R, 0, Math.PI / 2),
    ...arc(Dl + R, Hl - Hw - R, R, Math.PI / 2, Math.PI),
  ];

  for (const right of [false, true]) {
    parts.push({
      id: `side-${right ? 'right' : 'left'}`, name: right ? m.part_side_right() : m.part_side_left(), category: 'frame', material: 'T1',
      size: [D, top, T1], origin: [0, 0, right ? L - T1 : 0],
      explode: [0, 0, right ? 220 : -220], profileCuts: [{ label: m.cut_leg_opening(), points: opening }, { label: m.cut_skirting_notch(), points: notch }],
      cuts: [
        cut([0, Hl, right ? 0 : T1 - Rz], [Rb, top, right ? Rz : T1], m.cut_back_rabbet(), true),
      ],
    });
  }
  const boards = [
    { id: 'bottom-board', name: m.part_bottom_board(), material: 'T1', y: Hl, t: T1, explode: -100 },
    { id: 'middle-board', name: m.part_middle_board(), material: 'T1', y: middleTop - T1, t: T1, explode: 40 },
    { id: 'top-board', name: m.part_top_board(), material: 'T2', y: top - T2, t: T2, explode: 160 },
  ] as const;
  for (const board of boards) parts.push({
    id: board.id, name: board.name, category: 'frame', material: board.material,
    size: [depth, board.t, L - 2 * T1], origin: [Rb, board.y, T1], explode: [0, board.explode, 0], cuts: [],
  });
  const deskD = D + Oh;
  const deskL = L + 2 * Oh;
  parts.push({
    id: 'desk', name: m.part_desk(), category: 'frame', material: 'T1',
    size: [deskD, T1, deskL], origin: [0, top, -Oh], explode: [0, 310, 0], cuts: [],
    profile: { plane: 'xz', points: [
      [0, 0], ...arc(deskD - R, R, R, -Math.PI / 2, 0),
      ...arc(deskD - R, deskL - R, R, 0, Math.PI / 2), [0, deskL],
    ] },
    note: m.note_desk(),
  });
  parts.push({
    id: 'center', name: m.part_center(), category: 'frame', material: 'T1',
    size: [depth, centerHeight, T1], origin: [Rb, middleTop, b], explode: [80, 100, 0], cuts: [],
  });
  parts.push({
    id: 'back', name: m.part_back(), category: 'backs', material: 'T3',
    size: [T3, backHeight, backWidth], origin: [Rb - T3, Hl, T1 - Rz], explode: [-150, 0, 0], cuts: [],
    profile: { plane: 'yz', points: [
      [c, 0], [backHeight, 0], [backHeight, backWidth], [c, backWidth], [0, backWidth - c], [0, c],
    ] },
    note: m.note_back(),
  });
  for (let column = 0; column < 2; column++) {
    const side = column ? 'right' : 'left';
    const bayZ = column ? b + T1 : T1;
    const frontZ = column ? (L + Dtol) / 2 : T1 + Dtol;
    const bodyZ = bayZ + Rc;
    const bodyX = D - T2 - Ddb;
    parts.push({
      id: `door-${side}`, name: column ? m.part_door_right() : m.part_door_left(), category: 'doors', material: 'T2',
      size: [T2, doorHeight, Wdf], origin: [D - T2, Hl + Dtol, frontZ],
      cuts: [], explode: [180, -60, column ? 90 : -90], motion: `door-${side}`,
      note: m.note_door(),
    });
    for (let row = 0; row < 2; row++) {
      const id = `drawer-${side}-${row ? 'lower' : 'upper'}`;
      const frontY = top - (row + 1) * Hd;
      const y = drawerBodyY(p, row);
      const drawer = [[m.drawer_left_upper, m.drawer_left_lower], [m.drawer_right_upper, m.drawer_right_lower]][column][row]();
      const common = { motion: id, explode: [220 + row * 100, row ? -30 : 100, column ? 90 : -90] as V3 };
      parts.push({
        ...common, id: `${id}-front`, name: m.drawer_front({ drawer }), category: 'fronts', material: 'T2',
        size: [T2, drawerHeight, Wdf], origin: [D - T2, frontY, frontZ], cuts: [],
        note: row ? m.note_front_lower() : m.note_front_upper(),
      });
      for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
        parts.push({
          ...common, id: `${id}-side-${sideIndex}`, name: (sideIndex ? m.drawer_side_end : m.drawer_side_start)({ drawer }),
          category: 'sides', material: 'T2', size: [Ddb, h, T2],
          origin: [bodyX, y, bodyZ + (sideIndex ? Wdb - T2 : 0)],
          explode: [common.explode[0], common.explode[1], common.explode[2] + (sideIndex ? 40 : -40)],
          cuts: [cut([0, 0, sideIndex ? 0 : T2 - Rz], [Ddb, T3, sideIndex ? Rz : T2], m.cut_bottom_rabbet(), true)],
        });
      }
      parts.push({
        ...common, id: `${id}-sub-front`, name: m.drawer_sub_front({ drawer }), category: 'subFronts', material: 'T2',
        size: [T2, h - T3, Wdb - 2 * T2], origin: [D - 2 * T2, y + T3, bodyZ + T2],
        explode: [common.explode[0] + 20, common.explode[1], common.explode[2]], cuts: [],
      });
      parts.push({
        ...common, id: `${id}-back`, name: m.drawer_back({ drawer }), category: 'drawerBacks', material: 'T2',
        size: [T2, h - T3, Wdb - 2 * T2], origin: [bodyX, y + T3, bodyZ + T2],
        explode: [common.explode[0] - 45, common.explode[1], common.explode[2]], cuts: [],
      });
      parts.push({
        ...common, id: `${id}-bottom`, name: m.drawer_bottom({ drawer }), category: 'bottoms', material: 'T3',
        size: [Ddb, T3, Wdb - 2 * T2 + 2 * Rz],
        origin: [bodyX, y, bodyZ + T2 - Rz],
        explode: [common.explode[0], common.explode[1] - 65, common.explode[2]], cuts: [],
      });
    }
  }
  for (const hole of makeJoinery(p).holes) {
    const part = parts.find(candidate => candidate.id === hole.part)!;
    (part.holes ??= []).push({ ...hole, at: hole.at.map((v, i) => v - part.origin[i]) as V3 });
  }
  return parts;
}

// Upper bodies sit Fo above the bottom of their fronts. Lower fronts are the same part mounted
// upside down, so their screws, at the body's mid-height, land Fo + Hb/2 below the front's top.
export function drawerBodyY(p: Params, row: number) {
  const frontY = p.H - p.T1 - (row + 1) * p.Hd;
  const h = dimensions(p).bodyHeight;
  return row ? frontY + p.Hd - p.Dtol - p.Fo - 2 * Math.floor(h / 2) : frontY + p.Fo;
}

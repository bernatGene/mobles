import type { ManifoldToplevel } from 'manifold-3d';
import { flatten, type Part, type V2, type Vertex } from './model';
import { canonical, outlinePolygons, plane, title, type Groove } from './drawings';
import { m } from './paraglide/messages.js';

export const stock: Record<Part['material'], V2> = { T1: [2500, 1530], T2: [2500, 1250], T3: [2500, 1250] };
export const MARGIN = 40, GAP = 20;
// One AutoCAD Colour Index colour per operation, the same in every file.
export const operations = {
  cut: { aci: 1, color: '#ff0000' },
  pocket: { aci: 3, color: '#00ff00' },
  through: { aci: 5, color: '#0000ff' },
  'blind-11.5': { aci: 4, color: '#00ffff' },
  'blind-21': { aci: 6, color: '#ff00ff' },
  countersink: { aci: 2, color: '#ffff00' },
  unknown: { aci: 30, color: '#ff7f00' },
};
export type Operation = keyof typeof operations;
export type FlatHole = { at: V2; diameter: number; operation: Operation };
// A part as the router sees it, machined face up, in its own frame with the origin at the lower-left of its bounding box.
export type FlatPart = {
  label: string; name: string; members: Part[]; material: Part['material']; thickness: number;
  width: number; height: number; area: number; outline: Vertex[][]; pockets: Vertex[][]; pocketDepths: number[]; holes: FlatHole[];
  // Label centre and size, upright in the part's frame.
  labelAt: V2; labelSize: number;
};
export type Placement = { flat: FlatPart; part: Part; x: number; y: number; rotation: 0 | 90 };
export type StockSheet = { material: Part['material']; size: V2; placements: Placement[]; fill: number };
export type Nesting = { sheets: StockSheet[]; flats: FlatPart[]; warnings: string[] };

const eps = 1e-6;
const near = (a: number, b: number, tolerance = eps) => Math.abs(a - b) < tolerance;
const fmt = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 2, useGrouping: false }).replace('.', ',');
const stems: Record<string, string> = {
  'side-left': 'LE', 'side-right': 'LD', 'bottom-board': 'TI', 'middle-board': 'TM', 'top-board': 'TS', desk: 'SO', center: 'PC',
  back: 'FA', doors: 'PO', fronts: 'FR', sides: 'LC', subFronts: 'FI', drawerBacks: 'FC', bottoms: 'BC',
};

// Bulge of the arc from `a` through its midpoint `mid` to `b`.
const bulge = (a: V2, mid: V2, b: V2) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  return -2 * (dx * (mid[1] - a[1]) - dy * (mid[0] - a[0])) / (dx * dx + dy * dy);
};

// The boolean flattens arcs; their points are found again among the source arcs' and folded back into bulges.
function withArcs(polygon: V2[], arcPoints: V2[]): Vertex[] {
  const onArc = polygon.map(p => arcPoints.some(q => near(p[0], q[0], 1e-3) && near(p[1], q[1], 1e-3)));
  const start = onArc.indexOf(false);
  if (start < 0) return polygon;
  const loop = [...polygon.slice(start), ...polygon.slice(0, start)];
  const flags = [...onArc.slice(start), ...onArc.slice(0, start)];
  const result: Vertex[] = [];
  for (let i = 0; i < loop.length;) {
    let j = i + 1;
    while (j < loop.length && flags[j]) j++;
    const end = loop[j % loop.length];
    result.push(j - i > 2 ? [...loop[i], bulge(loop[i], loop[i + Math.round((j - i) / 2)], end)] : loop[i]);
    i = j;
  }
  return result;
}

function pocket({ rect: [u0, v0, u1, v1], radius = 0 }: Groove, width: number, height: number): Vertex[] {
  const corners: V2[] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  return corners.flatMap(([u, v], i): Vertex[] => {
    if (!radius || [0, width].some(e => near(u, e)) || [0, height].some(e => near(v, e))) return [[u, v]];
    const [previous, next] = [corners[(i + 3) % 4], corners[(i + 1) % 4]];
    return [
      [u + Math.sign(previous[0] - u) * radius, v + Math.sign(previous[1] - v) * radius, Math.tan(Math.PI / 8)],
      [u + Math.sign(next[0] - u) * radius, v + Math.sign(next[1] - v) * radius],
    ];
  });
}

// The largest label size, then the spot nearest the centre, whose text box stays inside the outline and clear of holes and pockets.
function labelSpot(f: FlatPart): Pick<FlatPart, 'labelAt' | 'labelSize'> {
  const polygons = f.outline.map(flatten);
  const inside = ([x, y]: V2) => polygons.reduce((count, polygon) => count + polygon.filter(([x1, y1], i) => {
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    return (y1 > y) !== (y2 > y) && x < x1 + (y - y1) * (x2 - x1) / (y2 - y1);
  }).length, 0) % 2 === 1;
  const pockets = f.pockets.map(loop => [Math.min(...loop.map(v => v[0])), Math.min(...loop.map(v => v[1])), Math.max(...loop.map(v => v[0])), Math.max(...loop.map(v => v[1]))]);
  const centre: V2 = [f.width / 2, f.height / 2];
  const step = Math.min(f.width, f.height) / 24;
  const spots: V2[] = [];
  for (let x = step / 2; x < f.width; x += step) for (let y = step / 2; y < f.height; y += step) spots.push([x, y]);
  spots.sort((a, b) => Math.hypot(a[0] - centre[0], a[1] - centre[1]) - Math.hypot(b[0] - centre[0], b[1] - centre[1]));
  for (let size = Math.min(60, Math.max(12, f.height * 0.3)); size >= 8; size *= 0.85) {
    const [hw, hh, clear] = [f.label.length * 0.34 * size, 0.4 * size, 0.3 * size];
    const spot = spots.find(([x, y]) => {
      const [x0, y0, x1, y1] = [x - hw - clear, y - hh - clear, x + hw + clear, y + hh + clear];
      return ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as V2[]).every(inside)
        && !polygons.some(polygon => polygon.some(([u, v]) => u > x0 && u < x1 && v > y0 && v < y1))
        && !pockets.some(([u0, v0, u1, v1]) => u0 < x1 && u1 > x0 && v0 < y1 && v1 > y0)
        && !f.holes.some(({ at: [u, v], diameter }) => Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(y0 - v, 0, v - y1)) < diameter / 2);
    });
    if (spot) return { labelAt: spot, labelSize: size };
  }
  return { labelAt: centre, labelSize: 8 };
}

function flatPart(api: ManifoldToplevel, members: Part[], warnings: string[]): Omit<FlatPart, 'label' | 'labelAt' | 'labelSize'> {
  const part = members[0];
  const { geometry: g, map } = canonical(part);
  const swap = !!part.profile;
  const sources = [part.profile?.points ?? [], ...(part.profileCuts ?? []).map(c => c.points)];
  const arcPoints = sources.flatMap((loop, k) => loop.flatMap((v, i) => v[2]
    ? flatten([v, loop[(i + 1) % loop.length].slice(0, 2) as V2]).slice(1, 24).map(([x, y]) => map(k || !swap ? [x, y] : [y, x]))
    : []));
  const polygons = outlinePolygons(api, g);
  const area = Math.abs(polygons.reduce((sum, polygon) => sum + polygon.reduce((s, [x1, y1], i) => {
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    return s + (x1 * y2 - x2 * y1) / 2;
  }, 0), 0));
  const thickness = part.size[plane(part)[2]];
  const name = members.length > 1 ? title(part) : part.name;
  if (g.grooves.some(x => x.face === 'far') || g.faceHoles.some(h => h.face === 'far')) warnings.push(m.nesting_far_face({ name }));
  const holes = g.faceHoles.filter(h => h.face !== 'far').map(h => {
    const blind = `blind-${+h.depth.toFixed(2)}`;
    const operation: Operation = h.angle ? 'countersink' : h.face === 'both' ? 'through' : blind in operations ? blind as Operation : 'unknown';
    if (operation === 'unknown') warnings.push(m.nesting_unknown_depth({ name, diameter: fmt(h.diameter), depth: fmt(h.depth) }));
    return { at: h.at, diameter: h.diameter, operation };
  });
  const grooves = g.grooves.filter(x => x.face !== 'far');
  return {
    name, members, material: part.material, thickness, width: g.width, height: g.height, area,
    outline: polygons.map(p => withArcs(p, arcPoints)), pockets: grooves.map(x => pocket(x, g.width, g.height)),
    pocketDepths: grooves.map(x => x.depth), holes,
  };
}

// Identical means equal up to an in-plane rotation: parts lie machined face up and can't be flipped, so mirror twins differ.
// Each group gets one label; groups sharing a stem are numbered.
export function labelledGroups(parts: Part[]) {
  const groups = new Map<string, Part[]>();
  for (const part of parts) {
    const key = `${part.material}|${[...part.size].sort().join(',')}|${canonical(part).key}`;
    groups.set(key, [...groups.get(key) ?? [], part]);
  }
  const stem = (members: Part[]) => stems[members[0].id] ?? stems[members[0].category] ?? members[0].id;
  return [...groups.values()].map((members, _, all) => {
    const same = all.filter(other => stem(other) === stem(members));
    return { members, label: same.length > 1 ? `${stem(members)}${same.indexOf(members) + 1}` : stem(members) };
  });
}

function flatParts(api: ManifoldToplevel, parts: Part[], warnings: string[]): FlatPart[] {
  const flats: FlatPart[] = labelledGroups(parts).map(({ members, label }) => ({ ...flatPart(api, members, warnings), label, labelAt: [0, 0], labelSize: 0 }));
  const depths = new Set(flats.flatMap(f => f.pocketDepths.map(fmt)));
  if (depths.size > 1) warnings.push(m.nesting_pocket_depths({ depths: [...depths].join(', ') }));
  for (const f of flats) Object.assign(f, labelSpot(f));
  return flats;
}

type Rect = { x: number; y: number; w: number; h: number };

// MaxRects, best short side fit. Footprints include the gap, so the usable area is widened by one gap.
function pack(items: { flat: FlatPart; part: Part }[], material: Part['material'], warnings: string[]): StockSheet[] {
  const [W, H] = stock[material];
  const fresh: Rect = { x: MARGIN, y: MARGIN, w: W - 2 * MARGIN + GAP, h: H - 2 * MARGIN + GAP };
  const bins: { free: Rect[]; placements: Placement[] }[] = [];
  const best = (free: Rect[], flat: FlatPart) => {
    let found: { at: Rect; w: number; h: number; rotation: 0 | 90; score: number[] } | undefined;
    const compare = (a: number[], b: number[]) => a.map((x, i) => x - b[i]).find(d => Math.abs(d) > eps) ?? 0;
    for (const at of free) {
      for (const [w, h, rotation] of [[flat.width + GAP, flat.height + GAP, 0], [flat.height + GAP, flat.width + GAP, 90]] as const) {
        if (w > at.w + eps || h > at.h + eps) continue;
        const score = [Math.min(at.w - w, at.h - h), Math.max(at.w - w, at.h - h), at.y, at.x];
        if (!found || compare(score, found.score) < 0) found = { at, w, h, rotation, score };
      }
    }
    return found;
  };
  for (const item of items) {
    if (!best([fresh], item.flat)) { warnings.push(m.nesting_too_large({ label: item.flat.label, name: item.part.name })); continue; }
    let bin = bins.find(b => best(b.free, item.flat));
    if (!bin) bins.push(bin = { free: [fresh], placements: [] });
    const { at, w, h, rotation } = best(bin.free, item.flat)!;
    const used = { x: at.x, y: at.y, w, h };
    bin.placements.push({ ...item, x: at.x, y: at.y, rotation });
    const next: Rect[] = [];
    for (const f of bin.free) {
      if (used.x >= f.x + f.w - eps || used.x + w <= f.x + eps || used.y >= f.y + f.h - eps || used.y + h <= f.y + eps) { next.push(f); continue; }
      if (used.x > f.x + eps) next.push({ ...f, w: used.x - f.x });
      if (used.x + w < f.x + f.w - eps) next.push({ ...f, x: used.x + w, w: f.x + f.w - used.x - w });
      if (used.y > f.y + eps) next.push({ ...f, h: used.y - f.y });
      if (used.y + h < f.y + f.h - eps) next.push({ ...f, y: used.y + h, h: f.y + f.h - used.y - h });
    }
    const contains = (a: Rect, b: Rect) => a.x <= b.x + eps && a.y <= b.y + eps && a.x + a.w >= b.x + b.w - eps && a.y + a.h >= b.y + b.h - eps;
    bin.free = next.filter((a, i) => !next.some((b, j) => j !== i && contains(b, a) && (!contains(a, b) || j < i)));
  }
  return bins.map(({ placements }) => ({
    material, size: [W, H], placements, fill: placements.reduce((sum, p) => sum + p.flat.area, 0) / (W * H),
  }));
}

export function nest(api: ManifoldToplevel, parts: Part[]): Nesting {
  const warnings: string[] = [];
  const flats = flatParts(api, parts, warnings);
  const sheets = (Object.keys(stock) as Part['material'][]).flatMap(material => {
    const items = flats.filter(f => f.material === material).flatMap(flat => flat.members.map(part => ({ flat, part })))
      .sort((a, b) => b.flat.width * b.flat.height - a.flat.width * a.flat.height || (a.flat.label < b.flat.label ? -1 : a.flat.label > b.flat.label ? 1 : 0));
    return items.length ? pack(items, material, warnings) : [];
  });
  return { sheets, flats, warnings };
}

// A point of the part's frame in sheet millimetres. Rotation is 90° counter-clockwise, which keeps bulges as they are.
export const place = ({ flat, x, y, rotation }: Placement, [u, v]: V2 | Vertex): V2 => rotation ? [x + flat.height - v, y + u] : [x + u, y + v];

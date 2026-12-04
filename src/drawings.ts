import type { ManifoldToplevel } from 'manifold-3d';
import { flatten, type Part, type V2 } from './model';
import { m } from './paraglide/messages.js';

type Rect = [number, number, number, number];
type Face = 'near' | 'far' | 'both';
export type Groove = { rect: Rect; depth: number; face: Face; radius?: number };
type Side = 'top' | 'bottom' | 'left' | 'right';
// `face` is 'both' for through holes. Edge holes: `entry` is where the hole starts across the edge, `across` is from the near face.
export type FaceHole = { at: V2; diameter: number; depth: number; face: Face; angle?: number };
export type EdgeHole = { side: Side; along: number; entry: number; across: number; diameter: number; depth: number };
// Table cells: x, y, z of the hole's entry point and its designation lines.
export type HoleRow = { ref: string; cells: string[][] };
type Area = { x: number; y: number; w: number; h: number };
type Table = { x: number; y: number; w: number; h: number; blocks: HoleRow[][]; caption: string[] };
export type Sheet = {
  id: string; title: string; members: Part[]; mirrored: Part[]; material: Part['material']; thickness: number;
  width: number; height: number; outline: V2[][]; cuts: Rect[]; grooves: Groove[];
  faceHoles: FaceHole[]; edgeHoles: EdgeHole[]; holeList: HoleRow[]; holeHeader: string[]; holeRefs: Record<string, string>; holeColumns: number[];
  scale: number; area: Area; table?: Table; slot?: Area; sectionsAt?: 'slot' | 'right' | 'below'; mirrorBeside?: boolean;
};
// `anchors` are alternative points the leader may start from, best first; `sx` fixes the side, so radius leaders stay radial.
type Note = { anchors: { at: V2; sx?: number }[]; dir: V2; text: string; inner?: boolean };
type Box = [number, number, number, number];

// ISO 5457 A3 landscape: 20 mm filing margin on the left, 10 mm elsewhere.
const PAGE = { w: 420, h: 297, left: 20, frame: 10, tableW: 120, tableH: 22 };
const AREA = { x: PAGE.left, y: PAGE.frame, w: PAGE.w - PAGE.left - PAGE.frame, h: PAGE.h - 2 * PAGE.frame - PAGE.tableH - 2 };
// ISO 5455 recommended reduction scales, with 1:2,5, 1:3 and 1:4 between them so long boards fill the sheet.
const SCALES = [1, 2, 2.5, 3, 4, 5, 10, 20];
// ISO 128-20 line group 0.5 and ISO 3098 lettering h = 2.5 mm; the SVG font size is the em, about 1.4 h.
const WIDE = 0.5, NARROW = 0.25, TEXT = 3.5, CAP = 2.5, ARROW = 2.5;
const ROW = 8, FIRST_ROW = 9, NOTE_GAP = 7, MIRROR_GAP = 9, STRIP_GAP = 8, SECTION_GAP = 8;
const LIST = { row: 4.6 };
const round3 = (v: number) => Number(v.toFixed(3));
// Hole references A, B, … AA, AB, …, without I, O and Q, which read as digits.
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const holeRef = (i: number): string => (i >= LETTERS.length ? holeRef(Math.floor(i / LETTERS.length) - 1) : '') + LETTERS[i % LETTERS.length];
// One reference per drilled position: concentric face holes (counterbores) share it.
export const featureKey = (h: FaceHole | EdgeHole) => 'side' in h
  ? `e|${h.side}|${round3(h.along)}|${round3(h.entry)}|${round3(h.across)}`
  : `f|${round3(h.at[0])}|${round3(h.at[1])}`;
const eps = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < eps;
// ISO 129-1 4.1.1: comma as the decimal marker, in every locale.
const fmt = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 2, useGrouping: false }).replace('.', ',');
const xml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
// Helvetica advance widths, rounded up.
export const textWidth = (text: string, size = TEXT) => size * [...text].reduce((w, c) => w + (
  /[0-9]/.test(c) ? 0.56 : /[ \u00a0.,;:'()|!ijl]/.test(c) ? 0.28 : /[ftrI]/.test(c) ? 0.34 : /[mwMW]/.test(c) ? 0.86
    : /[A-ZØ]/.test(c) ? 0.74 : c === '×' ? 0.59 : 0.56), 0);

export function plane(part: Part) {
  if (part.category === 'sides' || part.id.startsWith('side-') || part.id === 'center') return [0, 1, 2];
  if (part.category === 'bottoms' || ['desk', 'top-board', 'middle-board', 'bottom-board'].includes(part.id)) return [2, 0, 1];
  return [2, 1, 0];
}

const titles: Partial<Record<Part['category'], () => string>> = {
  backs: m.sheet_cabinet_back, doors: m.sheet_door, fronts: m.sheet_drawer_front, sides: m.sheet_drawer_side,
  subFronts: m.sheet_drawer_sub_front, drawerBacks: m.sheet_drawer_back, bottoms: m.sheet_drawer_bottom,
};
export const title = (part: Part) => titles[part.category]?.() ?? (part.id.startsWith('side-') ? m.sheet_side_board() : part.name);

function transforms(W: number, H: number) {
  return [
    { map: ([u, v]: V2): V2 => [u, v], w: W, h: H, flip: false },
    { map: ([u, v]: V2): V2 => [W - u, v], w: W, h: H, flip: true },
    { map: ([u, v]: V2): V2 => [u, H - v], w: W, h: H, flip: true },
    { map: ([u, v]: V2): V2 => [W - u, H - v], w: W, h: H, flip: false },
    { map: ([u, v]: V2): V2 => [v, u], w: H, h: W, flip: true },
    { map: ([u, v]: V2): V2 => [H - v, u], w: H, h: W, flip: false },
    { map: ([u, v]: V2): V2 => [v, W - u], w: H, h: W, flip: false },
    { map: ([u, v]: V2): V2 => [H - v, W - u], w: H, h: W, flip: true },
  ];
}

// Lays the board flat with its longest side horizontal and its grooves facing the viewer.
// Turning a board over is a 2D reflection, so identical boards always get the same drawing.
// `mirror` swaps the faces, which gives the drawing of the board's mirror image.
export function canonical(part: Part, mirror = false) {
  const [u, v, n] = plane(part);
  const W = part.size[u], H = part.size[v];
  const viewedFace = ((v - u + 3) % 3 === 1) !== mirror ? 'B' : 'A';
  const rawGrooves: { rect: Rect; depth: number; face: 'A' | 'B' | 'AB'; radius?: number }[] = [];
  for (const cut of part.cuts.filter(c => c.groove)) {
    const rect: Rect = [cut.min[u], cut.min[v], cut.max[u], cut.max[v]];
    const depth = cut.max[n] - cut.min[n];
    const face = near(cut.min[n], 0) ? 'A' : 'B';
    const twin = rawGrooves.find(g => g.rect.every((x, i) => near(x, rect[i])) && near(g.depth, depth) && g.face !== face);
    if (twin) twin.face = 'AB';
    else rawGrooves.push({ rect, depth, face, radius: cut.radius });
  }
  const cuts = part.cuts.filter(c => !c.groove).map(c => [c.min[u], c.min[v], c.max[u], c.max[v]] as Rect);
  const T = part.size[n];
  const rawHoles = (part.holes ?? []).map(h => ({
    at: [h.at[u], h.at[v]] as V2, step: (h.axis === u ? [h.dir, 0] : [0, h.dir]) as V2,
    edge: h.axis !== n, n: h.at[n], diameter: h.diameter, depth: h.depth, angle: h.angle,
    face: near(h.depth, T) ? 'AB' : near(h.at[n], 0) ? 'A' : 'B',
  }));
  const outer: V2[] = part.profile ? flatten(part.profile.points).map(([x, z]) => [z, x]) : [[0, 0], [W, 0], [W, H], [0, H]];
  const holes = (part.profileCuts ?? []).map(c => flatten(c.points));
  const round = (x: number) => Math.round(x * 1000) / 1000 + 0;
  const pointsKey = (points: V2[]) => points.map(p => p.map(round).join(',')).sort().join(' ');
  const candidates = transforms(W, H).filter(t => t.w >= t.h - eps).map(t => {
    const rect = ([u0, v0, u1, v1]: Rect): Rect => {
      const [a, b] = [t.map([u0, v0]), t.map([u1, v1])];
      return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    };
    const seen = (viewedFace === 'B') !== t.flip ? 'B' : 'A';
    const grooves = rawGrooves.map(g => ({ rect: rect(g.rect), depth: g.depth, face: (g.face === 'AB' ? 'both' : g.face === seen ? 'near' : 'far') as Face, radius: g.radius }));
    const faceHoles: FaceHole[] = rawHoles.filter(h => !h.edge).map(h => ({
      at: t.map(h.at), diameter: h.diameter, depth: h.depth, ...h.angle ? { angle: h.angle } : {},
      face: h.face === 'AB' ? 'both' : h.face === seen ? 'near' : 'far',
    }));
    const edgeHoles: EdgeHole[] = rawHoles.filter(h => h.edge).map(h => {
      const at = t.map(h.at), next = t.map([h.at[0] + h.step[0], h.at[1] + h.step[1]]);
      const [du, dv] = [next[0] - at[0], next[1] - at[1]];
      const side: Side = du > 0.5 ? 'left' : du < -0.5 ? 'right' : dv > 0.5 ? 'bottom' : 'top';
      const vertical = Math.abs(du) > 0.5;
      return { side, along: at[vertical ? 1 : 0], entry: at[vertical ? 0 : 1], across: seen === 'A' ? h.n : T - h.n, diameter: h.diameter, depth: h.depth };
    });
    const geometry = { width: t.w, height: t.h, cuts: cuts.map(rect), outer: outer.map(t.map), holes: holes.map(h => h.map(t.map)), grooves, faceHoles, edgeHoles };
    const key = JSON.stringify([
      geometry.cuts.map(r => r.map(round).join(',')).sort(),
      pointsKey(geometry.outer), geometry.holes.map(pointsKey).sort(),
      grooves.map(g => [...g.rect.map(round), round(g.depth), g.face].join(',')).sort(),
      faceHoles.map(h => [...h.at.map(round), h.diameter, round(h.depth), h.face, h.angle ?? 0].join(',')).sort(),
      edgeHoles.map(h => [h.side, round(h.along), round(h.entry), round(h.across), h.diameter, round(h.depth)].join(',')).sort(),
    ]);
    const nearHoles = faceHoles.filter(h => h.face === 'near').length;
    return { geometry, map: t.map, key, score: grooves.filter(g => g.face !== 'far').length * 1000 + nearHoles };
  });
  const best = Math.max(...candidates.map(c => c.score));
  return candidates.filter(c => c.score === best).sort((a, b) => a.key < b.key ? -1 : 1)[0];
}

export function drawingSheets(api: ManifoldToplevel, parts: Part[]): Sheet[] {
  const groups = new Map<string, { members: Part[]; mirrored: Part[]; geometry: ReturnType<typeof canonical>['geometry'] }>();
  for (const part of parts) {
    const { geometry, key } = canonical(part);
    const prefix = `${part.material}|${[...part.size].sort().join(',')}|`;
    const mirrored = groups.get(prefix + canonical(part, true).key);
    if (!groups.has(prefix + key) && mirrored) {
      mirrored.members.push(part);
      mirrored.mirrored.push(part);
      continue;
    }
    const group = groups.get(prefix + key) ?? { members: [], mirrored: [], geometry };
    group.members.push(part);
    groups.set(prefix + key, group);
  }
  const sheets = [...groups.values()].map(({ members, mirrored, geometry: g }) => {
    const polygons = outlinePolygons(api, g);
    const part = members[0];
    const sheet: Sheet = {
      id: part.id, title: title(part), members, mirrored, material: part.material,
      thickness: part.size[plane(part)[2]], width: g.width, height: g.height,
      outline: polygons, cuts: [...g.cuts, ...g.holes.map(bounds)], grooves: g.grooves,
      faceHoles: g.faceHoles, edgeHoles: g.edgeHoles, holeList: [], holeHeader: [], holeRefs: {}, holeColumns: [], scale: SCALES.at(-1)!, area: AREA,
    };
    holeList(sheet);
    // The largest scale at which the views fit beside some placement of the hole table, with the mirror image
    // under the view or beside it, whichever is larger.
    const fits = (s: number, { area, slot }: { area: Area; slot?: Area }, at: Sheet['sectionsAt'], mirrorBeside: boolean) => {
      const { extents, sections, sectionsH, sectionsW, below } = layout({ ...sheet, scale: s, sectionsAt: at, mirrorBeside });
      const copies = mirrored.length && !mirrorBeside ? 2 : 1;
      const room = !sections.length || (at === 'slot' ? !!slot && sectionsW <= slot.w && Math.max(...sections.map(x => x.h)) <= slot.h
        : at === 'right' ? sectionsH <= area.h : sectionsW <= area.w);
      return room && g.width / s + extents.left + extents.right <= area.w
        && copies * g.height / s + (copies - 1) * MIRROR_GAP + extents.top + extents.bottom + below <= area.h;
    };
    const options = tablePlacements(sheet).flatMap(o => (mirrored.length ? [false, true] : [false]).map(mirrorBeside => ({ ...o, mirrorBeside })));
    const placement = (s: number, o: (typeof options)[number]) => (['slot', 'right', 'below'] as const).find(at => fits(s, o, at, o.mirrorBeside));
    const scale = SCALES.find(s => options.some(o => placement(s, o))) ?? SCALES.at(-1)!;
    const chosen = options.find(o => placement(scale, o)) ?? options[0];
    Object.assign(sheet, { scale, area: chosen.area, table: chosen.table, slot: chosen.slot, mirrorBeside: chosen.mirrorBeside, sectionsAt: placement(scale, chosen) ?? 'right' });
    return sheet;
  });
  const titles = sheets.map(s => s.title);
  sheets.forEach((sheet, i) => {
    const same = titles.flatMap((t, j) => t === titles[i] ? [j] : []);
    if (same.length > 1) sheet.title += ` ${String.fromCharCode(65 + same.indexOf(i))}`;
  });
  return sheets;
}

// The blank's outline minus its profile cuts and the box cuts, as seen in the drawing.
export function outlinePolygons(api: ManifoldToplevel, g: { outer: V2[]; holes: V2[][]; cuts: Rect[] }) {
  let outline = new api.CrossSection([g.outer], 'EvenOdd');
  for (const tool of [...g.holes, ...g.cuts.map(([u0, v0, u1, v1]): V2[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]])]) {
    const section = new api.CrossSection([tool], 'EvenOdd');
    const next = outline.subtract(section);
    outline.delete(); section.delete();
    outline = next;
  }
  const polygons = outline.toPolygons() as V2[][];
  outline.delete();
  return polygons;
}

// ISO 129-1 Cartesian coordinate dimensioning in tabular form: every drilled position has a reference (a letter per
// designation, numbered when several holes share it) at the hole and a table row with the coordinates of its entry point (x, y from the origin at the blank's lower-left corner, z from the
// visible face) and its ISO 15786 designation. Concentric holes (counterbores) share a reference, largest diameter first;
// a designation without depth is a through hole.
function holeList(sheet: Sheet) {
  const designation = (h: FaceHole | EdgeHole) => 'face' in h && h.angle ? `Ø${fmt(h.diameter)} × ${fmt(h.angle)}°`
    : 'face' in h && h.face === 'both' ? `Ø${fmt(h.diameter)}` : `Ø${fmt(h.diameter)} × ${fmt(h.depth)}`;
  const centres = new Map<string, FaceHole[]>();
  for (const hole of sheet.faceHoles) centres.set(featureKey(hole), [...centres.get(featureKey(hole)) ?? [], hole]);
  const byPosition = (a: { at: number[] }, b: { at: number[] }) => a.at.map((v, k) => v - b.at[k]).find(d => Math.abs(d) > eps) ?? 0;
  const face = [...centres].map(([key, parts]) => {
    parts.sort((a, b) => b.diameter - a.diameter);
    const blind = parts.find(h => h.face !== 'both');
    return { key, at: [...parts[0].at, blind?.face === 'far' ? sheet.thickness : 0], hole: parts.map(designation) };
  }).sort(byPosition);
  const edge = sheet.edgeHoles.map(h => ({
    key: featureKey(h), hole: [designation(h)],
    at: h.side === 'left' || h.side === 'right' ? [h.entry, h.along, h.across] : [h.along, h.entry, h.across],
  })).sort(byPosition);
  const groups = new Map<string, typeof face>();
  for (const row of [...face, ...edge]) groups.set(row.hole.join('|'), [...groups.get(row.hole.join('|')) ?? [], row]);
  sheet.holeRefs = {};
  sheet.holeList = [...groups.values()].flatMap((rows, g) => rows.map(({ key, at, hole }, i) => {
    const ref = holeRef(g) + (rows.length > 1 ? i + 1 : '');
    sheet.holeRefs[key] = ref;
    return { ref, cells: [...at.map(v => [fmt(v)]), hole] };
  }));
  sheet.holeHeader = [m.hole_column_no(), 'x', 'y', 'z', m.hole_column_hole()];
  sheet.holeColumns = sheet.holeHeader.map((title, i) =>
    Math.max(textWidth(title), ...sheet.holeList.flatMap(row => i ? row.cells[i - 1] : [row.ref]).map(line => textWidth(line))) + 3);
}

const BLOCK_GAP = 3;
const rowLines = (row: HoleRow) => Math.max(...row.cells.map(c => c.length));
const linesOf = (rows: HoleRow[]) => rows.reduce((n, row) => n + rowLines(row), 0);

// Where the hole table can go: along the bottom left of the title block, or down the right-hand side above it,
// split into side-by-side blocks. The views keep 4 mm clear of it.
// Each comes with the free slot between the title block and whatever is left of it.
function tablePlacements(sheet: Sheet): { area: Area; table?: Table; slot: Area }[] {
  const [slotEnd, bottom] = [PAGE.w - PAGE.frame - PAGE.tableW - 4, PAGE.h - PAGE.frame - 1];
  const band = { x: AREA.x, y: AREA.y + AREA.h, w: slotEnd - AREA.x, h: bottom - AREA.y - AREA.h };
  if (!sheet.holeList.length) return [{ area: AREA, slot: band }];
  const blockW = sheet.holeColumns.reduce((a, b) => a + b, 0);
  const table = (count: number) => {
    const per = Math.ceil(linesOf(sheet.holeList) / count);
    const blocks: HoleRow[][] = [[]];
    for (const row of sheet.holeList) {
      if (blocks.length < count && blocks.at(-1)!.length && linesOf(blocks.at(-1)!) + rowLines(row) > per) blocks.push([]);
      blocks.at(-1)!.push(row);
    }
    const w = blocks.length * blockW + (blocks.length - 1) * BLOCK_GAP;
    const caption = wrap(m.hole_list_title().split(' · ').map(p => p.replaceAll(' ', '\u00a0')).join('\u00a0· '), w - 3);
    return { blocks, caption, w, h: (caption.length + 1 + Math.max(...blocks.map(linesOf))) * LIST.row + 1 };
  };
  const options: { area: Area; table: Table; slot: Area }[] = [];
  for (const count of [1, 2, 3]) {
    const t = table(count);
    if (t.w > PAGE.w - PAGE.left - PAGE.frame - PAGE.tableW - 4) break;
    const y = PAGE.h - PAGE.frame - t.h;
    const x = PAGE.left + t.w + 6;
    options.push({ area: { ...AREA, h: Math.min(AREA.h, y - 4 - AREA.y) }, table: { ...t, x: PAGE.left, y }, slot: { x, y, w: slotEnd - x, h: bottom - y } });
  }
  for (const count of [1, 2, 3]) {
    const t = table(count);
    if (PAGE.frame + 2 + t.h > PAGE.h - PAGE.frame - PAGE.tableH - 2) continue;
    const x = PAGE.w - PAGE.frame - t.w;
    options.push({ area: { ...AREA, w: x - 4 - AREA.x }, table: { ...t, x, y: PAGE.frame + 2 }, slot: band });
    break;
  }
  return options;
}

function wrap(text: string, width: number) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (textWidth(next) > width && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}


function bounds(points: V2[]): Rect {
  const us = points.map(p => p[0]), vs = points.map(p => p[1]);
  return [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
}

function inside(polygons: V2[][], [x, y]: V2) {
  let count = 0;
  for (const polygon of polygons) {
    polygon.forEach(([x1, y1], i) => {
      const [x2, y2] = polygon[(i + 1) % polygon.length];
      if ((y1 > y) !== (y2 > y) && x < x1 + (y - y1) * (x2 - x1) / (y2 - y1)) count++;
    });
  }
  return count % 2 === 1;
}

function radii(polygons: V2[][]) {
  const arcs: { mid: V2; dir: V2; r: number; concave: boolean; chamfer?: boolean }[] = [];
  for (const polygon of polygons) {
    const count = polygon.length;
    const diagonal = polygon.map((p, i) => {
      const q = polygon[(i + 1) % count];
      return Math.abs(q[0] - p[0]) > eps && Math.abs(q[1] - p[1]) > eps;
    });
    const start = diagonal.findIndex((d, i) => !d && diagonal[(i + 1) % count]);
    if (start < 0) continue;
    for (let i = 1; i <= count; i++) {
      const first = (start + i) % count;
      if (!diagonal[first] || diagonal[(first - 1 + count) % count]) continue;
      let length = 0;
      while (diagonal[(first + length) % count]) length++;
      const a = polygon[first], b = polygon[(first + length) % count];
      // A single diagonal edge is a 45° chamfer, pointing toward the corner it removes.
      if (length === 1 && near(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) {
        const mid: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const corner: V2 = inside(polygons, [a[0] + (b[0] - a[0]) * 0.001, b[1] + (a[1] - b[1]) * 0.001]) ? [b[0], a[1]] : [a[0], b[1]];
        arcs.push({ mid, dir: [Math.sign(corner[0] - mid[0]), Math.sign(corner[1] - mid[1])], r: Math.abs(b[0] - a[0]), concave: false, chamfer: true });
        continue;
      }
      const mid = polygon[(first + Math.floor(length / 2)) % count];
      const dir: V2 = [Math.sign(mid[0] - (a[0] + b[0]) / 2), Math.sign(mid[1] - (a[1] + b[1]) / 2)];
      const concave = inside(polygons, [mid[0] + dir[0] * 0.5, mid[1] + dir[1] * 0.5]);
      arcs.push({ mid, dir: concave ? [-dir[0], -dir[1]] : dir, r: Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.SQRT2, concave });
    }
  }
  return arcs;
}

// Outermost point where the line `axis = coord` meets the outline, in direction `sign` along the other axis.
function outlineReach(polygons: V2[][], coord: number, axis: 0 | 1, sign: 1 | -1) {
  const other = 1 - axis;
  const hits: number[] = [];
  for (const polygon of polygons) {
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length];
      if (near(p[axis], coord)) hits.push(p[other]);
      else if ((p[axis] - coord) * (q[axis] - coord) < 0) hits.push(p[other] + (coord - p[axis]) * (q[other] - p[other]) / (q[axis] - p[axis]));
    });
  }
  if (!hits.length) return NaN;
  return sign > 0 ? Math.max(...hits) : Math.min(...hits);
}

const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Whether the segment [x1, y1, x2, y2] passes through the box (Liang–Barsky clipping).
function crosses([x1, y1, x2, y2]: Box, [bx0, by0, bx1, by1]: Box) {
  let [t0, t1] = [0, 1];
  const [dx, dy] = [x2 - x1, y2 - y1];
  for (const [p, q] of [[-dx, x1 - bx0], [dx, bx1 - x1], [-dy, y1 - by0], [dy, by1 - y1]]) {
    if (Math.abs(p) < eps) { if (q < 0) return false; continue; }
    if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
    if (t0 > t1) return false;
  }
  return true;
}

// Whether two segments intersect.
function meets([ax, ay, bx, by]: Box, [cx, cy, dx, dy]: Box) {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

// Offset from (x, y) to the nearest point of the segment.
function nearestOn([x1, y1, x2, y2]: Box, x: number, y: number): V2 {
  const length = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  const t = length ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length)) : 0;
  return [x1 + t * (x2 - x1) - x, y1 + t * (y2 - y1) - y];
}

function layout(sheet: Sheet) {
  const { width: W, height: H } = sheet;
  const marks: Record<Side, Set<number>> = { top: new Set(), bottom: new Set(), left: new Set(), right: new Set() };
  const add = (side: Side, coord: number) => {
    const max = side === 'top' || side === 'bottom' ? W : H;
    const key = Number(coord.toFixed(6));
    const opposite = ({ top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const)[side];
    if (!near(coord, 0) && !near(coord, max) && !marks[opposite].has(key)) marks[side].add(key);
  };
  const local: { horizontal: boolean; from: V2; to: number; span: [number, number] }[] = [];
  for (const [u0, v0, u1, v1] of sheet.cuts) {
    const bottom = (v0 + v1) / 2 <= H / 2, left = (u0 + u1) / 2 <= W / 2;
    const [touchL, touchR, touchB, touchT] = [near(u0, 0), near(u1, W), near(v0, 0), near(v1, H)];
    const midU = !touchL && !touchR, midV = !touchB && !touchT;
    if (midU && touchB !== touchT) local.push({ horizontal: false, from: [u1, touchB ? 0 : H], to: touchB ? v1 : v0, span: [u0, u1] });
    else for (const v of [v0, v1]) add(left ? 'left' : 'right', v);
    if (midV && touchL !== touchR) local.push({ horizontal: true, from: [touchL ? 0 : W, v1], to: touchL ? u1 : u0, span: [v0, v1] });
    else for (const u of [u0, u1]) add(bottom ? 'bottom' : 'top', u);
  }
  const covered = (horizontal: boolean, coord: number) => [...(horizontal ? ['top', 'bottom'] : ['left', 'right']) as Side[]].some(side => marks[side].has(Number(coord.toFixed(6))));
  // An opening's depth goes inside it, off the holes' centre lines; with no clear spot there, just beside the wall farther
  // from holes, extended from the wall's inner corner.
  const localDims = local.filter(d => !covered(d.horizontal, d.to)).flatMap(d => {
    const [k, from] = d.horizontal ? [0, d.from[0]] : [1, d.from[1]];
    const [a0, a1, reach] = [Math.min(from, d.to), Math.max(from, d.to), 12 * sheet.scale];
    const clearance = (c: number) => Math.min(Infinity, ...sheet.faceHoles.filter(h => h.at[k] > a0 - reach && h.at[k] < a1 + reach)
      .map(h => (Math.abs(h.at[1 - k] - c) - h.diameter / 2) / sheet.scale));
    const c = [0.5, 0.35, 0.65, 0.25, 0.75].map(f => d.span[0] + (d.span[1] - d.span[0]) * f).find(o => clearance(o) >= 2.5);
    if (c !== undefined) return [{ ...d, c, beside: false }];
    const sides = [d.span[0] - 4 * sheet.scale, d.span[1] + 4 * sheet.scale];
    return [{ ...d, c: clearance(sides[0]) > clearance(sides[1]) ? sides[0] : sides[1], beside: true }];
  });
  const notes: Note[] = [];
  const grooveGroups = new Map<string, Groove[]>();
  for (const groove of sheet.grooves) {
    const [u0, v0, u1, v1] = groove.rect;
    const alongU = u1 - u0 >= v1 - v0;
    const [a0, a1, c0, c1, length] = alongU ? [u0, u1, v0, v1, H] : [v0, v1, u0, u1, W];
    const low = (c0 + c1) / 2 <= length / 2;
    const side: Side = alongU ? low ? 'bottom' : 'top' : low ? 'left' : 'right';
    for (const a of [a0, a1]) add(side, a);
    const key = [alongU, fmt(c1 - c0), fmt(groove.depth), fmt(low ? c0 : length - c1), groove.face].join('|');
    grooveGroups.set(key, [...grooveGroups.get(key) ?? [], groove]);
  }
  // Each kind of groove is dimensioned in a partial section (ISO 128-44) at an enlarged ISO 5455 scale, lettered after the holes.
  // The section shows the board from its edge to just past the groove; its width and offset go beyond the grooved face,
  // its depth and the thickness beyond the edge.
  const size = ({ rect: [a0, b0, a1, b1] }: Groove) => a1 - a0 + b1 - b0;
  const sections = [...grooveGroups.values()].map((grooves, i) => {
    const sorted = [...grooves].sort((a, b) => size(b) - size(a));
    const { rect: [u0, v0, u1, v1], depth, face } = sorted[0];
    const alongU = u1 - u0 >= v1 - v0, T = sheet.thickness;
    const [c0, c1, length] = alongU ? [v0, v1, H] : [u0, u1, W];
    const low = (c0 + c1) / 2 <= length / 2;
    const span = (low ? c1 : length - c0) + 8;
    const e = [5, 2, 1].find(s => Math.max(T, span) * s <= 60) ?? 1;
    const [chain, edge, title] = [FIRST_ROW + CAP + 3, FIRST_ROW + ROW + CAP + 3, 7];
    const pad = alongU
      ? { l: face === 'far' ? chain : 4, r: face === 'far' ? 4 : chain, t: title + (low ? 4 : edge), b: low ? edge : 4, w: T * e, h: span * e }
      : { l: low ? edge : 4, r: low ? 4 : edge, t: title + (face === 'far' ? chain : 4), b: face === 'far' ? 4 : chain, w: span * e, h: T * e };
    return { ref: holeRef(new Set(sheet.holeList.map(r => r.ref.replace(/\d+$/, ''))).size + i), grooves: sorted, alongU, low, c0, c1, length, depth, face, span, e, pad, w: pad.l + pad.w + pad.r, h: pad.t + pad.h + pad.b };
  });
  const arcs = radii(sheet.outline);
  for (const kind of [...new Set(arcs.map(a => `${a.chamfer ? 'C' : 'R'}${fmt(a.r)}`))]) {
    const same = arcs.filter(a => `${a.chamfer ? 'C' : 'R'}${fmt(a.r)}` === kind);
    const size = same[0].chamfer ? `${fmt(same[0].r)} × 45°` : `R${fmt(same[0].r)}`;
    notes.push({ anchors: same.map(a => ({ at: a.mid, sx: a.dir[0] })), dir: same[0].dir, inner: same[0].concave, text: `${same.length > 1 ? `${same.length}× ` : ''}${size}` });
  }
  const rows: Record<Side, number[][]> = { top: [], bottom: [], left: [], right: [] };
  for (const side of Object.keys(marks) as Side[]) {
    if (marks[side].size) rows[side].push([0, ...[...marks[side]].sort((a, b) => a - b), side === 'top' || side === 'bottom' ? W : H]);
  }
  // The overall size goes on the side with fewer rows; with a tie or one row apart, where its extension lines are shortest.
  const gap = (side: Side) => {
    const [axis, sign, edge, ends] = ({ top: [0, 1, H, [0, W]], bottom: [0, -1, 0, [0, W]], left: [1, -1, 0, [0, H]], right: [1, 1, W, [0, H]] } as const)[side];
    return ends.reduce((sum, c) => sum + Math.abs(edge - (outlineReach(sheet.outline, c, axis, sign) || edge)), 0);
  };
  const pick = (a: Side, b: Side) => Math.abs(rows[a].length - rows[b].length) <= 1 && Math.abs(gap(a) - gap(b)) > eps
    ? gap(a) < gap(b) ? a : b : rows[a].length <= rows[b].length ? a : b;
  rows[pick('top', 'bottom')].push([0, W]);
  rows[pick('right', 'left')].push([0, H]);
  // Values sit above their lines (left of vertical ones), so only top and left rows need room for text beyond the outermost line.
  const rowsExtent = (side: Side) => rows[side].length ? FIRST_ROW + (rows[side].length - 1) * ROW + (side === 'top' || side === 'left' ? CAP + 4 : 2.5) : 0;
  const notesOn = (vertical: 'top' | 'bottom') => notes.filter(n => !n.inner && (n.dir[1] > 0) === (vertical === 'top')).length;
  // A top note's text stands above its reference line and must stay 2 mm inside the frame.
  const noteExtent = (side: 'top' | 'bottom') => notesOn(side) ? NOTE_GAP * notesOn(side) + CAP + (side === 'top' ? 3 : -1) : 0;
  // First-angle projection (ISO 128-30): the view of an edge sits on the opposite side of the main view.
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
  const strips = (['left', 'right', 'top', 'bottom'] as Side[]).flatMap(edge => {
    const holes = sheet.edgeHoles.filter(h => h.side === edge);
    return holes.length ? [{ edge, side: opposite[edge], holes, extent: STRIP_GAP + sheet.thickness / sheet.scale + 1 }] : [];
  });
  const strip = (side: Side) => strips.find(s => s.side === side)?.extent ?? 0;
  // Room for the "0" next to the origin symbols.
  const origin = sheet.faceHoles.length + sheet.edgeHoles.length ? 6 : 0;
  // Sections stand in a free slot of the sheet, else in a column right of the view, else in a row below the views.
  const beside = rowsExtent('right') + strip('right');
  const sectionsH = sections.reduce((sum, s) => sum + s.h, 0) + (sections.length - 1) * SECTION_GAP;
  const sectionsW = sections.reduce((sum, s) => sum + s.w, 0) + (sections.length - 1) * SECTION_GAP;
  const column = sections.length && sheet.sectionsAt === 'right' ? SECTION_GAP + Math.max(...sections.map(s => s.w)) : 0;
  const below = sections.length && sheet.sectionsAt === 'below' ? SECTION_GAP + Math.max(...sections.map(s => s.h)) + (sheet.mirrored.length ? 6 : 0) : 0;
  const aside = sheet.mirrored.length && sheet.mirrorBeside ? MIRROR_GAP + sheet.width / sheet.scale + origin : 0;
  const extents = {
    top: Math.max(rowsExtent('top') + noteExtent('top') + strip('top'), aside && CAP + 4),
    bottom: Math.max(rowsExtent('bottom'), origin) + noteExtent('bottom') + strip('bottom'),
    left: Math.max(rowsExtent('left') + strip('left'), origin), right: beside + aside + column,
  };
  return { rows, notes, local: localDims, extents, rowsExtent, noteExtent, strips, sections, sectionsH, sectionsW, below, beside, aside };
}

export function sheetSvg(sheet: Sheet, index: number, total: number): string {
  const { width: W, height: H, scale } = sheet;
  const { rows, notes, local, extents, rowsExtent, noteExtent, strips, sections, sectionsH, sectionsW, below, beside, aside } = layout(sheet);
  const pieceW = W / scale, pieceH = H / scale;
  const { area, table } = sheet;
  const left = area.x + (area.w - pieceW - extents.left - extents.right) / 2 + extents.left;
  const mirrorH = sheet.mirrored.length && !aside ? MIRROR_GAP + pieceH : 0;
  const top = area.y + (area.h - pieceH - mirrorH - extents.top - extents.bottom - below) / 2 + extents.top;
  const X = (u: number) => left + u / scale;
  const Y = (v: number) => top + pieceH - v / scale;
  const tx = PAGE.w - PAGE.frame - PAGE.tableW, ty = PAGE.h - PAGE.frame - PAGE.tableH;

  // Everything drawn is registered so later text can be placed clear of it.
  const out: string[] = [];
  const boxes: Box[] = [[tx, ty, PAGE.w, PAGE.h]];
  if (table) boxes.push([table.x - 1, table.y - 1, table.x + table.w + 1, table.y + table.h + 1]);
  const segments: Box[] = [], dimLines: Box[] = [], extLines: Box[] = [];
  let dimensioning: false | 'ext' | 'dim' = false;
  const circles: [number, number, number][] = [];
  // ISO 5457 centring marks, reaching 5 mm into the frame.
  const border: string[] = [];
  const [midX, midY, edges] = [PAGE.w / 2, PAGE.h / 2, { l: PAGE.left, r: PAGE.w - PAGE.frame, t: PAGE.frame, b: PAGE.h - PAGE.frame }];
  for (const [x1, y1, x2, y2] of [[midX, 0, midX, edges.t + 5], [midX, PAGE.h, midX, edges.b - 5], [0, midY, edges.l + 5, midY], [PAGE.w, midY, edges.r - 5, midY]]) {
    border.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="0.7"/>`);
    segments.push([x1, y1, x2, y2]);
  }
  // 1 mm clear of the frame for the whole line box, which reaches above the capitals.
  const inFrame = (b: Box) => b[0] > PAGE.left + 1 && b[2] < PAGE.w - PAGE.frame - 1 && b[1] > PAGE.frame + 2 && b[3] < PAGE.h - PAGE.frame - 1.5;
  const hits = (b: Box) => !inFrame(b) || boxes.some(o => overlaps(o, b)) || segments.some(s => crosses(s, b))
    || circles.some(([x, y, r]) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])) < r + 0.2);
  const line = (x1: number, y1: number, x2: number, y2: number, width = NARROW, extra = '') => {
    out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${width}"${extra}/>`);
    segments.push([x1, y1, x2, y2]);
    if (dimensioning) (dimensioning === 'dim' ? dimLines : extLines).push([x1, y1, x2, y2]);
  };
  // Closed filled arrowhead with a 30° included angle (ISO 129-1 terminator), tip at (x, y) pointing along (dx, dy).
  const arrow = (x: number, y: number, dx: number, dy: number) => {
    const [bx, by, s] = [x - dx * ARROW, y - dy * ARROW, ARROW * Math.tan(Math.PI / 12)];
    out.push(`<path d="M${x},${y} L${bx - dy * s},${by + dx * s} L${bx + dy * s},${by - dx * s} Z" stroke="none"/>`);
    segments.push([x, y, bx - dy * s, by + dx * s], [x, y, bx + dy * s, by - dx * s]);
  };
  const dot = (x: number, y: number) => out.push(`<circle cx="${x}" cy="${y}" r="0.5" stroke="none"/>`);
  type Anchor = 'start' | 'middle' | 'end';
  const textBox = (x: number, y: number, content: string, size = TEXT, anchor: Anchor = 'middle', vertical = false): Box => {
    const w = textWidth(content, size), a = anchor === 'start' ? 0 : anchor === 'middle' ? w / 2 : w;
    const [up, down] = [size * 0.75, size * 0.22];
    return vertical ? [x - up, y - w + a, x + down, y + a] : [x - a, y - up, x - a + w, y + down];
  };
  const text = (x: number, y: number, content: string, size = TEXT, anchor: Anchor = 'middle', vertical = false, attrs = '') => {
    boxes.push(textBox(x, y, content, size, anchor, vertical));
    const transform = vertical ? ` transform="rotate(-90 ${x} ${y})"` : '';
    out.push(`<text stroke="none" x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}"${transform}${attrs}>${xml(content)}</text>`);
  };
  const outline = (X: (u: number) => number, Y: (v: number) => number, polygons: V2[][]) => {
    out.push(`<path d="${polygons.map(p => `M${p.map(([u, v]) => `${X(u)},${Y(v)}`).join(' L')} Z`).join(' ')}" fill="none" stroke-width="${WIDE}" stroke-linejoin="round"/>`);
    for (const polygon of polygons) polygon.forEach(([u, v], i) => {
      const [nu, nv] = polygon[(i + 1) % polygon.length];
      segments.push([X(u), Y(v), X(nu), Y(nv)]);
    });
  };
  // Holes are drawn true to scale with centre lines; holes in the far face are hidden, so dashed.
  const spots: { x: number; y: number; r: number; ref: string; within?: (x: number, y: number) => boolean }[] = [];
  const hole = (x: number, y: number, r: number, hidden: boolean) => {
    out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke-width="${hidden || r < 1 ? NARROW : WIDE}"${hidden ? ' stroke-dasharray="0.9 0.6"' : ''}/>`);
    circles.push([x, y, r]);
  };
  const centreLines = (x: number, y: number, r: number) => {
    line(x - r - 1.5, y, x + r + 1.5, y);
    line(x, y - r - 1.5, x, y + r + 1.5);
  };
  // ISO 129-1 origin symbol for the hole coordinates, with its value.
  const origins: { x: number; y: number; prefer?: V2 }[] = [];
  const stripRefs: { vertical: boolean; sign: number; outer: number; inner: number; refs: { x: number; y: number; r: number; ref: string }[] }[] = [];
  const origin = (x: number, y: number, prefer?: V2) => {
    out.push(`<circle cx="${x}" cy="${y}" r="1.2" fill="none" stroke-width="${NARROW}"/>`);
    circles.push([x, y, 1.2]);
    origins.push({ x, y, prefer });
  };

  const piece = (X: (u: number) => number, Y: (v: number) => number) => {
    outline(X, Y, sheet.outline);
    for (const { rect: [u0, v0, u1, v1], face } of sheet.grooves) {
      const [x0, y0, x1, y1] = [X(u0), Y(v0), X(u1), Y(v1)];
      // Narrow edges where wide ones would close up the groove; dashed when it is in the far face.
      const width = face === 'far' || Math.min(u1 - u0, v1 - v0) / scale < 1.2 ? NARROW : WIDE;
      const dash = face === 'far' ? ' stroke-dasharray="0.9 0.6"' : '';
      line(x0, y0, x1, y0, width, dash); line(x1, y0, x1, y1, width, dash); line(x1, y1, x0, y1, width, dash); line(x0, y1, x0, y0, width, dash);
    }
    const centres = new Map<string, { x: number; y: number; r: number }>();
    for (const h of sheet.faceHoles) {
      const [x, y, r] = [X(h.at[0]), Y(h.at[1]), h.diameter / 2 / scale];
      hole(x, y, r, h.face === 'far');
      if ((centres.get(featureKey(h))?.r ?? -1) < r) centres.set(featureKey(h), { x, y, r });
    }
    // Letters stay on the material of their own view.
    const within = (x: number, y: number) => inside(sheet.outline, [(x - X(0)) * scale * Math.sign(X(1) - X(0)), (Y(0) - y) * scale]);
    for (const [key, { x, y, r }] of centres) {
      centreLines(x, y, r);
      spots.push({ x, y, r, ref: sheet.holeRefs[key], within });
    }
  };
  piece(X, Y);
  const hasHoles = sheet.faceHoles.length + sheet.edgeHoles.length > 0;
  if (hasHoles) origin(X(0), Y(0), strips.some(s => s.side === 'left') ? [1, 1] : undefined);
  if (mirrorH) {
    const mirrorTop = Y(0) + extents.bottom + MIRROR_GAP;
    const mirrorY = (v: number) => mirrorTop + pieceH - v / scale;
    piece(u => X(W - u), mirrorY);
    // The mirror image keeps the hole table valid with x measured leftwards from its lower-right corner.
    if (hasHoles) origin(X(W), mirrorY(0));
    text(X(0), mirrorTop - 2.5, m.mirrored_view(), TEXT, 'start');
  }
  if (aside) {
    const mirrorX = (u: number) => X(W) + beside + MIRROR_GAP + (W - u) / scale;
    piece(mirrorX, Y);
    if (hasHoles) origin(mirrorX(0), Y(0), [1, 1]);
    text(mirrorX(W), Y(H) - 2.5, m.mirrored_view(), TEXT, 'start');
  }

  for (const { edge, side, holes } of strips) {
    const vertical = side === 'left' || side === 'right';
    const sign = side === 'right' || side === 'bottom' ? 1 : -1;
    const offset = vertical ? rowsExtent(side) : rowsExtent(side) + noteExtent(side);
    const inner = { right: X(W), left: X(0), top: Y(H), bottom: Y(0) }[side] + sign * (offset + STRIP_GAP);
    const T = sheet.thickness, length = vertical ? H : W;
    // In first-angle projection the near face is the side of the edge view away from the main view.
    const P = (along: number, across: number): V2 => {
      const d = inner + sign * (T - across) / scale;
      return vertical ? [d, Y(along)] : [X(along), d];
    };
    const corners = [P(0, 0), P(length, 0), P(length, T), P(0, T)];
    out.push(`<path d="M${corners.map(p => p.join(',')).join(' L')} Z" fill="none" stroke-width="${WIDE}"/>`);
    corners.forEach((p, i) => segments.push([...p, ...corners[(i + 1) % 4]] as Box));
    // Outline edges parallel to the view direction, where the nearest face seen from this edge changes depth.
    const axis = vertical ? 1 : 0;
    const reach = (c: number) => outlineReach(sheet.outline, c, axis, edge === 'right' || edge === 'top' ? 1 : -1);
    const steps = new Set(sheet.outline.flatMap(polygon => polygon.filter((p, i) => near(p[axis], polygon[(i + 1) % polygon.length][axis])).map(p => p[axis])));
    for (const c of steps) if (c > eps && c < length - eps && !near(reach(c - 0.5), reach(c + 0.5))) line(...P(c, 0), ...P(c, T), WIDE);
    // Grooves that run out at this edge show as notches in its face.
    for (const { rect: [u0, v0, u1, v1], depth, face } of sheet.grooves) {
      if (!near({ left: u0, right: W - u1, bottom: v0, top: H - v1 }[edge], 0)) continue;
      const [a0, a1] = vertical ? [v0, v1] : [u0, u1];
      for (const [f, d] of [[0, depth], [T, T - depth]].filter((_, i) => face === 'both' || (face === 'near') === (i === 0))) {
        line(...P(a0, f), ...P(a0, d), WIDE); line(...P(a0, d), ...P(a1, d), WIDE); line(...P(a1, d), ...P(a1, f), WIDE);
      }
    }
    const centres = new Map<string, { x: number; y: number; r: number }>();
    for (const h of holes) {
      const [[x, y], r] = [P(h.along, h.across), h.diameter / 2 / scale];
      hole(x, y, r, false);
      if ((centres.get(featureKey(h))?.r ?? -1) < r) centres.set(featureKey(h), { x, y, r });
    }
    for (const { x, y, r } of centres.values()) centreLines(x, y, r);
    stripRefs.push({ vertical, sign, outer: inner + sign * T / scale, inner, refs: [...centres].map(([key, c]) => ({ ...c, ref: sheet.holeRefs[key] })) });
    origin(...P(0, 0), vertical ? [0, 1] : [-1, 0]);
  }

  // Dimension lines first; their values are placed once every line is down.
  dimensioning = 'ext';
  const dimLine = (x1: number, y1: number, x2: number, y2: number) => {
    dimensioning = 'dim';
    line(x1, y1, x2, y2);
    dimensioning = 'ext';
  };
  const values: (() => void)[] = [];
  const dimension = (horizontal: boolean, at: number, ps: number[], labels: string[]) => {
    const d = Math.sign(ps.at(-1)! - ps[0]);
    let [lo, hi] = [Math.min(...ps), Math.max(...ps)];
    const short = ps.slice(1).map((p, i) => Math.abs(p - ps[i]) < 2 * ARROW + 1);
    const tip = (p: number, s: number) => horizontal ? arrow(p, at, s, 0) : arrow(at, p, 0, s);
    // Arrowheads inside each span that has room; outside at the ends of a short span, a dot between two short spans.
    ps.forEach((p, j) => {
      const l = j > 0 ? short[j - 1] : undefined, r = j < ps.length - 1 ? short[j] : undefined;
      if (l === false) tip(p, d);
      if (r === false) tip(p, -d);
      if (l === false || r === false) return;
      if (l && r) horizontal ? dot(p, at) : dot(at, p);
      else {
        const s = l ? -d : d;
        tip(p, s);
        [lo, hi] = [Math.min(lo, p - s * (ARROW + 2)), Math.max(hi, p - s * (ARROW + 2))];
      }
    });
    horizontal ? dimLine(lo, at, hi, at) : dimLine(at, lo, at, hi);
    labels.forEach((label, i) => values.push(() => {
      const [a, b] = [ps[i], ps[i + 1]];
      const w = textWidth(label), gap = short[i] ? ARROW + 2.5 : 1.5;
      const box = (along: number, lift = 0) => textBox(horizontal ? along : at - 1.5 - lift, horizontal ? at - 1.5 - lift : along, label, TEXT, 'middle', !horizontal);
      // Values read from the bottom or the right, above the line: centred, else beyond an end of the chain, else lifted on a leader.
      const options: { along: number; lift: number }[] = [];
      if (w + 3 <= Math.abs(b - a)) options.push({ along: (a + b) / 2, lift: 0 });
      if (i === 0) options.push({ along: a - d * (gap + w / 2), lift: 0 });
      if (i === labels.length - 1) options.push({ along: b + d * (gap + w / 2), lift: 0 });
      for (let k = 1; k <= 3; k++) options.push({ along: (a + b) / 2, lift: k * (CAP + 2.5) });
      const { along, lift } = options.find(o => !hits(box(o.along, o.lift))) ?? options[0];
      const [s, e] = [along - w / 2 - 0.5, along + w / 2 + 0.5];
      if (s < Math.min(a, b) || e > Math.max(a, b)) {
        const [from, to] = s < Math.min(a, b) ? [Math.min(s, lo), lo] : [hi, Math.max(e, hi)];
        if (!lift && to > from) horizontal ? dimLine(from, at, to, at) : dimLine(at, from, at, to);
      }
      if (lift) horizontal ? dimLine(along, at, along, at - lift - 0.6) : dimLine(at, along, at - lift - 0.6, along);
      text(horizontal ? along : at - 1.5 - lift, horizontal ? at - 1.5 - lift : along, label, TEXT, 'middle', !horizontal);
    }));
  };

  for (const side of Object.keys(rows) as Side[]) {
    rows[side].forEach((coords, row) => {
      const horizontal = side === 'top' || side === 'bottom';
      const sign = side === 'top' || side === 'left' ? -1 : 1;
      const edge = side === 'top' ? Y(H) : side === 'bottom' ? Y(0) : side === 'left' ? X(0) : X(W);
      const at = edge + sign * (FIRST_ROW + row * ROW);
      const pos = (c: number) => horizontal ? X(c) : Y(c);
      const lengths = coords.slice(1).map((c, i) => c - coords[i]);
      // Open chain: the longest span follows from the overall dimension.
      const omitted = coords.length === 2 ? -1 : lengths.indexOf(Math.max(...lengths));
      const kept = lengths.map((_, i) => i !== omitted);
      coords.forEach((c, i) => {
        if (!kept[i - 1] && !kept[i]) return;
        const reach = horizontal ? Y(outlineReach(sheet.outline, c, 0, side === 'top' ? 1 : -1)) : X(outlineReach(sheet.outline, c, 1, side === 'right' ? 1 : -1));
        const [from, to] = [(Number.isNaN(reach) ? edge : reach) + sign, at + sign * 2];
        horizontal ? line(pos(c), from, pos(c), to) : line(from, pos(c), to, pos(c));
      });
      for (const run of [coords.slice(0, Math.max(omitted, 0) + 1), coords.slice(omitted + 1)]) {
        if (run.length >= 2) dimension(horizontal, at, run.map(pos), run.slice(1).map((c, i) => fmt(c - run[i])));
      }
    });
  }

  // Opening depths inside the opening, with an extension line across its open side.
  for (const { horizontal, from: [fu, fv], to, span: [s0, s1], c, beside } of local) {
    const label = fmt(Math.abs(to - (horizontal ? fu : fv)));
    const wall = c < s0 ? s0 : s1, out = Math.sign(c - wall);
    if (horizontal) {
      if (beside) line(X(to), Y(wall) - out, X(to), Y(c) - out * 2);
      else line(X(fu), Y(s0), X(fu), Y(s1));
      dimension(true, Y(c), [X(fu), X(to)], [label]);
    } else {
      if (beside) line(X(wall) + out, Y(to), X(c) + out * 2, Y(to));
      else line(X(s0), Y(fv), X(s1), Y(fv));
      dimension(false, X(c), [Y(fv), Y(to)], [label]);
    }
  }
  dimensioning = false;

  // Groove sections, seen as the arrows on the cutting plane show (ISO 128-44). As in first-angle projection the near face is
  // away from the view, and the section keeps the view's orientation.
  const tallest = Math.max(0, ...sections.map(s => s.h));
  let [sectionX, sectionY] = sheet.sectionsAt === 'slot' ? [sheet.slot!.x, sheet.slot!.y + (sheet.slot!.h - tallest) / 2]
    : sheet.sectionsAt === 'below' ? [Math.min(Math.max(X(W / 2) - sectionsW / 2, area.x), area.x + area.w - sectionsW), Y(0) + extents.bottom + mirrorH + below - tallest]
    : [X(W) + beside + aside + SECTION_GAP, Math.min(Math.max((Y(H) + Y(0)) / 2 - sectionsH / 2, area.y), area.y + area.h - sectionsH)];
  for (const { ref, grooves, alongU, low, c0, c1, length, depth, face, span, e, pad, w, h } of sections) {
    const T = sheet.thickness, k = alongU ? 0 : 1;
    const [cEdge, cBreak] = low ? [0, span] : [length, length - span];
    const reach = (a: number, sign: 1 | -1) => outlineReach(sheet.outline, a, k, sign);
    const P = (a: number, c: number): V2 => alongU ? [X(a), Y(c)] : [X(c), Y(a)];
    // The cutting plane crosses the longest groove clear of holes, with its ends clear of the dimensioning.
    const [a0, a1] = alongU ? [grooves[0].rect[0], grooves[0].rect[2]] : [grooves[0].rect[1], grooves[0].rect[3]];
    const ends = (a: number) => ([-1, 1] as const).map(sign => {
      const [px, py] = P(a, reach(a, sign));
      const o: V2 = alongU ? [0, -sign] : [sign, 0], d: V2 = alongU ? [1, 0] : [0, 1];
      const q: V2 = [px + o[0] * 5, py + o[1] * 5], tip: V2 = [q[0] + d[0] * 5, q[1] + d[1] * 5];
      const [lx, ly, anchor] = alongU ? [tip[0] + 1, q[1] + CAP / 2, 'start' as const] : [q[0], tip[1] + 1 + CAP, 'middle' as const];
      return { p: [px + o[0], py + o[1]] as V2, q, d, tip, lx, ly, anchor, label: textBox(lx, ly, ref, TEXT, anchor) };
    });
    const clean = (a: number) => near(reach(a, low ? -1 : 1), cEdge)
      && sheet.faceHoles.every(hole => Math.abs(hole.at[k] - a) > hole.diameter / 2 + 3)
      && sheet.edgeHoles.every(hole => (hole.side === 'left' || hole.side === 'right') === alongU || Math.abs(hole.along - a) > hole.diameter / 2 + 3);
    const free = (a: number) => ends(a).every(({ p, q, tip, label }) => !hits([label[0] - 0.5, label[1] - 0.5, label[2] + 0.5, label[3] + 0.5])
      && ![[...p, ...q], [...q, ...tip]].some(s => segments.some(o => meets(s as Box, o))));
    // Off the middle, where the overall dimension's value sits.
    const at = [0.35, 0.65, 0.25, 0.75, 0.45, 0.55, 0.15, 0.85].map(f => a0 + (a1 - a0) * f).filter(clean);
    const a = at.find(free) ?? at[0] ?? (a0 + a1) / 2;
    line(...P(a, reach(a, -1)), ...P(a, reach(a, 1)), NARROW, ' stroke-dasharray="6 1 0.5 1"');
    for (const { p, q, d, tip, lx, ly, anchor } of ends(a)) {
      line(...p, ...q, WIDE);
      line(...q, tip[0] - d[0] * ARROW * 0.8, tip[1] - d[1] * ARROW * 0.8);
      arrow(...tip, ...d);
      text(lx, ly, ref, TEXT, anchor);
    }

    const [rx0, ry0] = [sectionX + pad.l, sectionY + pad.t];
    const [rx1, ry1] = [rx0 + pad.w, ry0 + pad.h];
    text((rx0 + rx1) / 2, sectionY + 4.5, `${ref}–${ref} (${e}:1)`);
    if (sheet.sectionsAt === 'right') sectionY += h + SECTION_GAP;
    else sectionX += w + SECTION_GAP;
    const [cLo, cHi] = [Math.min(cEdge, cBreak), Math.max(cEdge, cBreak)];
    const S = (c: number, z: number): V2 => alongU ? [rx1 - z * e, ry1 - (c - cLo) * e] : [rx0 + (c - cLo) * e, ry1 - z * e];
    const nearSide = face !== 'far', farSide = face !== 'near';
    const cut: V2[] = [[cLo, 0], ...nearSide ? [[c0, 0], [c0, depth], [c1, depth], [c1, 0]] as V2[] : [], [cHi, 0], [cHi, T],
      ...farSide ? [[c1, T], [c1, T - depth], [c0, T - depth], [c0, T]] as V2[] : [], [cLo, T]];
    const polygon = cut.map(([c, z]) => S(c, z));
    // The outline runs from one end of the break line round to the other.
    const start = low ? cut.findIndex(([c, z]) => c === cHi && z === T) : 0;
    const contour = [...polygon.slice(start), ...polygon.slice(0, start)];
    out.push(`<path d="M${contour.map(p => p.join(',')).join(' L')}" fill="none" stroke-width="${WIDE}" stroke-linejoin="round"/>`);
    contour.slice(1).forEach((p, i) => segments.push([...contour[i], ...p] as Box));
    // ISO 128-50 hatching at 45°.
    const sum = polygon.map(([x, y]) => x + y);
    for (let t = Math.min(...sum) + 1.3; t < Math.max(...sum); t += 2.5) {
      const xs = polygon.flatMap(([x1, y1], i) => {
        const [x2, y2] = polygon[(i + 1) % polygon.length];
        const [f1, f2] = [x1 + y1 - t, x2 + y2 - t];
        return (f1 > 0) === (f2 > 0) ? [] : [x1 + f1 / (f1 - f2) * (x2 - x1)];
      }).sort((p, q) => p - q);
      for (let j = 0; j + 1 < xs.length; j += 2) line(xs[j], t - xs[j], xs[j + 1], t - xs[j + 1]);
    }
    // ISO 128-20 break line: straight with one zigzag, a little past both faces.
    const [b0, b1] = [S(cBreak, -2 / e), S(cBreak, T + 2 / e)];
    const along: V2 = [(b1[0] - b0[0]) / Math.hypot(b1[0] - b0[0], b1[1] - b0[1]), (b1[1] - b0[1]) / Math.hypot(b1[0] - b0[0], b1[1] - b0[1])];
    const across: V2 = [along[1], -along[0]];
    const mid: V2 = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2];
    const zig = [[-1.2, 0], [-0.4, 1.5], [0.4, -1.5], [1.2, 0]].map(([s, n]) => [mid[0] + along[0] * s + across[0] * n, mid[1] + along[1] * s + across[1] * n]);
    const breakLine = [b0, ...zig, b1];
    out.push(`<path d="M${breakLine.map(p => p.join(',')).join(' L')}" fill="none" stroke-width="${NARROW}"/>`);
    breakLine.slice(1).forEach((p, i) => segments.push([...breakLine[i], ...p] as Box));

    dimensioning = 'ext';
    const extension = (from: V2, dir: V2, length: number) => line(from[0] + dir[0], from[1] + dir[1], from[0] + dir[0] * length, from[1] + dir[1] * length);
    // Width and offset beyond the grooved face (the near one when both are).
    const zf = nearSide ? 0 : T;
    const faceOut: V2 = alongU ? [nearSide ? 1 : -1, 0] : [0, nearSide ? 1 : -1];
    // A rabbet starts at the edge, so it has no offset to dimension.
    const chain = [cEdge, ...low ? [c0, c1] : [c1, c0]].filter((c, i, all) => !i || !near(c, all[i - 1]));
    const faceAt = (alongU ? S(cEdge, zf)[0] : S(cEdge, zf)[1]) + (nearSide ? 1 : -1) * FIRST_ROW;
    chain.forEach(c => extension(S(c, zf), faceOut, FIRST_ROW + 2));
    dimension(!alongU, faceAt, chain.map(c => S(c, zf)[alongU ? 1 : 0]), chain.slice(1).map((c, i) => fmt(Math.abs(c - chain[i]))));
    // Depth and thickness beyond the edge; the groove bottom's extension line crosses the land between groove and edge.
    const edgeOut: V2 = alongU ? [0, low ? 1 : -1] : [low ? -1 : 1, 0];
    const edgeAt = (row: number) => S(cEdge, 0)[alongU ? 1 : 0] + edgeOut[alongU ? 1 : 0] * (FIRST_ROW + row * ROW);
    const wall = low ? c0 : c1;
    for (const z of [0, T]) extension(S(cEdge, z), edgeOut, FIRST_ROW + ROW + 2);
    const depths = [...nearSide ? [[0, depth]] : [], ...farSide ? [[T - depth, T]] : []];
    for (const [z0, z1] of depths) {
      const z = z0 ? z0 : z1, [wx, wy] = S(wall, z), [ex, ey] = S(cEdge, z);
      line(wx, wy, ex + edgeOut[0] * (FIRST_ROW + 2), ey + edgeOut[1] * (FIRST_ROW + 2));
      dimension(alongU, edgeAt(0), [S(cEdge, z0), S(cEdge, z1)].map(p => p[alongU ? 0 : 1]), [fmt(depth)]);
    }
    dimension(alongU, edgeAt(1), [S(cEdge, 0), S(cEdge, T)].map(p => p[alongU ? 0 : 1]), [fmt(T)]);
    dimensioning = false;
  }
  values.splice(0).forEach(place => place());
  dimensioning = false;

  // ISO 128-22 leaders: oblique, arrowhead on the line or edge they point at, text on a horizontal reference line.
  // The anchor furthest along its note's direction takes the innermost level, so leaders never cross.
  const placed = notes.map(note => {
    const vertical: 'top' | 'bottom' = note.dir[1] > 0 ? 'top' : 'bottom';
    const edge = vertical === 'top' ? Y(H) - rowsExtent('top') : Y(0) + rowsExtent('bottom');
    return { note, vertical, edge, key: X(note.anchors[0].at[0]) };
  }).sort((a, b) => b.note.dir[0] * b.key - a.note.dir[0] * a.key);
  const levels = { top: 0, bottom: 0 };
  const LEADING = TEXT * 1.3;
  for (const { note, vertical, edge } of placed) {
    const sy = vertical === 'top' ? -1 : 1;
    // A long note may break onto two lines above its reference line.
    const words = note.text.split(' ');
    const half = words.findIndex((_, i) => textWidth(words.slice(0, i + 1).join(' ')) >= textWidth(note.text) / 2) + 1;
    const variants = [[note.text], [words.slice(0, half).join(' '), words.slice(half).join(' ')].filter(Boolean)];
    const candidates = (lines: string[]) => {
      const width = Math.max(...lines.map(l => textWidth(l))) + 2;
      // The reference line may turn back over the leader (`tx`), which keeps radial leaders on the sheet.
      return [0, 1, 2, 3, 4, 5].flatMap(k => note.anchors.flatMap(({ at: [u, v], sx: fixed }) => (fixed ? [fixed] : [note.dir[0], -note.dir[0]]).flatMap(sx => [sx, -sx].map(tx => {
        const level = levels[vertical] + k;
        const [px, py] = [X(u), Y(v)];
        const d = note.inner ? 7 + level * NOTE_GAP : Math.max(8, Math.abs(edge - py) + NOTE_GAP * (1 + level) - 2);
        const [ex, ey] = [px + sx * d, py + sy * d];
        const [first, last] = [textBox(ex + tx, ey - 1 - (lines.length - 1) * LEADING, lines[0], TEXT, tx > 0 ? 'start' : 'end'), textBox(ex + tx, ey - 1, lines.at(-1)!, TEXT, tx > 0 ? 'start' : 'end')];
        const box: Box = [Math.min(first[0], last[0]) - 0.5, first[1] - 0.5, Math.max(first[2], last[2]) + 0.5, last[3] + 0.5];
        const legs: Box[] = [[px, py, ex, ey], [ex, ey, ex + tx * width, ey]];
        const clean = !hits(box) && !crosses(legs[0], box) && !legs.some(leg => boxes.some(b => crosses(leg, b)));
        const over = (set: Box[]) => legs.some(leg => set.some(seg => meets(leg, seg)));
        // Best: crosses no dimensioning; then: crosses extension lines only.
        return { lines, width, level, sx, tx, px, py, ex, ey, rank: (!clean ? 3 : over(dimLines) ? 2 : over(extLines) ? 1 : 0) + (tx === sx ? 0 : 0.5) };
      }))));
    };
    const pick = (lines: string[]) => candidates(lines).sort((a, b) => a.rank - b.rank)[0];
    const single = pick(variants[0]);
    const best = single.rank < 3 || variants[1].length < 2 ? single : [pick(variants[1])].find(o => o.rank < 3) ?? single;
    const { lines, width, level, sx, tx, px, py, ex, ey } = best;
    if (!note.inner) levels[vertical] = level + 1;
    arrow(px, py, -sx * Math.SQRT1_2, -sy * Math.SQRT1_2);
    line(px + sx * ARROW * 0.7, py + sy * ARROW * 0.7, ex, ey);
    line(ex, ey, ex + tx * width, ey);
    lines.forEach((content, i) => text(ex + tx, ey - 1 - (lines.length - 1 - i) * LEADING, content, TEXT, tx > 0 ? 'start' : 'end'));
  }

  // Short labels (hole references, origin values) go in the first free spot around their point, `prefer` first.
  // A hole reference sits next to its hole, clearly nearer to it and off the centre lines of others; where holes crowd,
  // it goes on a leader whose arrowhead ends on the hole outline (ISO 15786 4.2).
  const tag = (x: number, y: number, r: number, content: string, prefer?: V2, leader = true, pad = 0.3, within?: (x: number, y: number) => boolean) => {
    const w = textWidth(content);
    const box = (bx: number, by: number) => textBox(bx, by, content, TEXT, 'start');
    const taken = (b: Box) => hits([b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]);
    const rank = ([dx, dy]: number[]) => prefer ? -(dx * prefer[0] + dy * prefer[1]) : 0;
    const directions = [[1, -1], [-1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]].sort((a, b) => rank(a) - rank(b));
    const options = [r + 1.2, r + 2.8].flatMap(dist => directions.map(([dx, dy]) => {
      const k = dx && dy ? dist * Math.SQRT1_2 : dist;
      return { bx: dx > 0 ? x + k : dx < 0 ? x - k - w : x - w / 2, by: dy < 0 ? y - k : dy > 0 ? y + k + CAP : y + CAP / 2 };
    }));
    const gap = (b: Box, [cx, cy, cr]: [number, number, number]) => Math.hypot(Math.max(b[0] - cx, 0, cx - b[2]), Math.max(b[1] - cy, 0, cy - b[3])) - cr;
    const others = spots.filter(s => s.x !== x || s.y !== y);
    const crowded = others.some(s => Math.hypot(s.x - x, s.y - y) < 5.5);
    const onPart = (b: Box) => !within || [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].every(([px, py]) => within(px, py));
    // A free-standing letter is clearly nearer its own hole and off other holes' centre-line extensions;
    // one on a leader only needs to stay off their short arms.
    const clear = (b: Box, onLeader = false, offPart = false) => (offPart || onPart(b)) && others.every(s => {
      const grown: Box = [b[0] - 0.6, b[1] - 0.6, b[2] + 0.6, b[3] + 0.6], arm = s.r + (onLeader ? 2 : 8);
      return (onLeader || gap(b, [s.x, s.y, s.r]) > gap(b, [x, y, r]) + 1.5)
        && !crosses([s.x - arm, s.y, s.x + arm, s.y], grown) && !crosses([s.x, s.y - arm, s.x, s.y + arm], grown);
    });
    const direct = crowded && leader ? undefined : options.find(o => !taken(box(o.bx, o.by)) && (!leader || clear(box(o.bx, o.by))))
      ?? options.find(o => !leader && !hits(box(o.bx, o.by)));
    if (direct || !leader) {
      const { bx, by } = direct ?? options.find(o => !hits(box(o.bx, o.by))) ?? options[0];
      return text(bx, by, content, TEXT, 'start');
    }
    // Off the material only when nothing on it is free; the leader then has to cross the outline but still ties the letter to its hole.
    for (const offPart of [false, true]) for (const length of [4, 7, 10, 13, 17, 21]) for (const [dx, dy] of directions.filter(([dx]) => dx)) {
      const [ux, uy] = [dx, dy].map(v => v / Math.hypot(dx, dy));
      const [ex, ey] = [x + ux * (r + length), y + uy * (r + length)];
      const { bx, by } = { bx: dx > 0 ? ex + 0.6 : ex - 0.6 - w, by: dy < 0 ? ey - 0.6 : dy > 0 ? ey + 0.6 + CAP : ey + CAP / 2 };
      const leg: Box = [x + ux * r, y + uy * r, ex, ey];
      const close = others.some(s => Math.hypot(...nearestOn(leg, s.x, s.y)) < s.r + 1.2);
      if (taken(box(bx, by)) || !clear(box(bx, by), true, offPart) || close || boxes.some(b => crosses(leg, b)) || !offPart && segments.some(seg => meets(leg, seg))) continue;
      arrow(x + ux * r, y + uy * r, -ux, -uy);
      line(x + ux * (r + ARROW * 0.8), y + uy * (r + ARROW * 0.8), ex, ey);
      return text(bx, by, content, TEXT, 'start');
    }
    const { bx, by } = options.find(o => !hits(box(o.bx, o.by))) ?? options[0];
    text(bx, by, content, TEXT, 'start');
  };
  // Edge-view letters stand level with their holes, all on one side of the view: outside it where the frame allows.
  for (const { vertical, sign, outer, inner, refs } of stripRefs) {
    const widest = Math.max(...refs.map(r => textWidth(r.ref)));
    const outward = vertical ? sign > 0 ? outer + 1.5 + widest < PAGE.w - PAGE.frame - 1 : outer - 1.5 - widest > PAGE.left + 1
      : sign > 0 || outer - 1.5 - TEXT > PAGE.frame + 1;
    const s = outward ? sign : -sign, edge = outward ? outer : inner;
    for (const { x, y, ref } of refs) {
      if (vertical) text(edge + s * 1.5, y + CAP / 2, ref, TEXT, s > 0 ? 'start' : 'end');
      else text(x, s > 0 ? edge + 1.5 + CAP : edge - 1.5, ref, TEXT, 'middle');
    }
  }
  // Origin values point away from the main view, clear of its dimensions.
  for (const { x, y, prefer } of origins) tag(x, y, 1.2, '0', prefer ?? [Math.sign(x - X(W / 2)) || 1, Math.sign(y - Y(H / 2)) || 1], false, 1.5);
  for (const { x, y, r, ref, within } of spots) tag(x, y, Math.max(r, 0.4), ref, undefined, true, 0.3, within);


  // ISO 129-1 thickness indicator for a flat part shown in one view, written inside the contour where it is free;
  // a groove section dimensions the thickness instead.
  const thickness = `t = ${fmt(sheet.thickness)}`;
  const [mx, my] = [X(W / 2), Y(H / 2)];
  const grid = Array.from({ length: Math.ceil(pieceW / 2) + 1 }, (_, i) => X(0) + i * 2)
    .flatMap(x => Array.from({ length: Math.ceil(pieceH / 2) + 1 }, (_, j) => [x, Y(0) - j * 2]))
    .sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my));
  const free = grid.map(([x, y]) => textBox(x, y, thickness, TEXT, 'middle')).find(b =>
    !hits([b[0] - 1.5, b[1] - 1.5, b[2] + 1.5, b[3] + 1.5])
    && [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].every(([x, y]) => inside(sheet.outline, [(x - left) * scale, (top + pieceH - y) * scale])));
  if (free && !sections.length) text((free[0] + free[2]) / 2, free[3] - TEXT * 0.22, thickness);

  if (table) {
    const cell = (x: number, y: number, lines: string[]) => lines.forEach((content, k) =>
      out.push(`<text stroke="none" x="${x + 1.5}" y="${y + (k + 1) * LIST.row - 1.4}" font-size="${TEXT}">${xml(content)}</text>`));
    cell(table.x, table.y, table.caption);
    const [top, bottom] = [table.y + table.caption.length * LIST.row, table.y + table.h];
    const blockW = sheet.holeColumns.reduce((a, b) => a + b, 0);
    table.blocks.forEach((rows, b) => {
      const x0 = table.x + b * (blockW + BLOCK_GAP);
      const cols = sheet.holeColumns.map((_, i) => x0 + sheet.holeColumns.slice(0, i).reduce((a, c) => a + c, 0));
      sheet.holeHeader.forEach((title, i) => cell(cols[i], top, [title]));
      let y = top + LIST.row;
      for (const row of rows) {
        out.push(`<line x1="${x0}" y1="${y}" x2="${x0 + blockW}" y2="${y}" stroke-width="${NARROW}"/>`);
        [[row.ref], ...row.cells].forEach((lines, i) => cell(cols[i], y, lines));
        y += rowLines(row) * LIST.row;
      }
      for (const x of cols.slice(1)) out.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke-width="${NARROW}"/>`);
      out.push(`<rect x="${x0}" y="${top}" width="${blockW}" height="${bottom - top}" fill="none" stroke-width="${WIDE}"/>`);
    });
  }

  const count = sheet.members.length - sheet.mirrored.length;
  const cells: [string, string][] = [
    [m.table_qty(), sheet.mirrored.length ? m.qty_mirrored({ count, mirrored: sheet.mirrored.length }) : String(count)],
    [m.table_thickness(), `${fmt(sheet.thickness)} (${sheet.material})`],
    [m.table_blank(), `${fmt(W)} × ${fmt(H)}`],
    [m.table_scale(), `1:${fmt(scale)}`],
    [m.table_sheet(), `${index + 1} / ${total}`],
  ];
  const widths = [32, 22, 30, 14, 22];
  const block: string[] = [];
  const blockText = (x: number, y: number, content: string, size: number, attrs = '') => block.push(`<text stroke="none" x="${x}" y="${y}" font-size="${size}"${attrs}>${xml(content)}</text>`);
  const blockLine = (x1: number, y1: number, x2: number, y2: number, width = NARROW) => block.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${width}"/>`);
  block.push(`<rect x="${tx}" y="${ty}" width="${PAGE.tableW}" height="${PAGE.tableH}" fill="none" stroke-width="${WIDE}"/>`);
  blockLine(tx, ty + 10, tx + PAGE.tableW, ty + 10);
  // Long titles shrink to stay clear of the project name; bold is about 8 % wider than textWidth's regular.
  const titleRoom = PAGE.tableW - 20 - Math.max(textWidth(m.table_project(), 2.5), textWidth(m.table_units(), 2.5)) - 5;
  blockText(tx + 2.5, ty + 7.5, sheet.title, Math.min(7, 7 * titleRoom / (1.08 * textWidth(sheet.title, 7))), ' font-weight="bold"');
  blockText(tx + PAGE.tableW - 20, ty + 4.3, m.table_project(), 2.5, ' text-anchor="end"');
  blockText(tx + PAGE.tableW - 20, ty + 8, m.table_units(), 2.5, ' text-anchor="end"');
  // ISO 5456-2 first-angle symbol: a truncated cone and its left-hand view, placed on the right.
  const [sx, sy] = [tx + PAGE.tableW - 17, ty + 5];
  block.push(`<path d="M${sx},${sy - 1.5} L${sx + 6},${sy - 3} L${sx + 6},${sy + 3} L${sx},${sy + 1.5} Z" fill="none" stroke-width="0.35"/>`);
  block.push(`<circle cx="${sx + 11}" cy="${sy}" r="3" fill="none" stroke-width="0.35"/><circle cx="${sx + 11}" cy="${sy}" r="1.5" fill="none" stroke-width="0.35"/>`);
  blockLine(sx - 1, sy, sx + 15, sy, 0.18);
  blockLine(sx + 11, sy - 4, sx + 11, sy + 4, 0.18);
  let cx = tx;
  cells.forEach(([label, value], i) => {
    if (i) blockLine(cx, ty + 10, cx, ty + PAGE.tableH);
    blockText(cx + 2, ty + 13.5, label, 2.5);
    blockText(cx + 2, ty + 19.5, value, TEXT);
    cx += widths[i];
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE.w * 4}" height="${PAGE.h * 4}" viewBox="0 0 ${PAGE.w} ${PAGE.h}" role="img" aria-label="${xml(m.sheet_label({ title: sheet.title }))}">
  <rect width="${PAGE.w}" height="${PAGE.h}" fill="white"/>
  <rect x="${PAGE.left}" y="${PAGE.frame}" width="${PAGE.w - PAGE.left - PAGE.frame}" height="${PAGE.h - 2 * PAGE.frame}" fill="none" stroke="#000" stroke-width="0.7"/>
  <g font-family="Arial, Helvetica, sans-serif" fill="#000" stroke="#000">${border.join('')}${out.join('')}${block.join('')}</g>
</svg>`;
}

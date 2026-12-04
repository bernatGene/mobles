import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Part, V3, Vertex } from './model';
import { makeSolid } from './solids';

// rhino3dm has no booleans and no way to assemble a Brep, so the cuts are made on a mesh by Manifold and the exact
// polysurface is rebuilt from it: every triangle lies on a plane, cylinder or cone we know analytically, the triangles
// of one surface make a face, and the borders between faces become exact lines and arcs. The result is written in
// openNURBS's own binary form, which rhino3dm does read.

type Plane = { o: V3; n: V3 };
// o + h·axis + (r + slope·h)(cos a·ex + sin a·ey) for a in [a0, a1]. Sectors of one surface share `id`.
type Rev = { o: V3; axis: V3; ex: V3; ey: V3; r: number; slope: number; a0: number; a1: number; id: number };
type Surface = Plane | Rev;
type V2 = [number, number];
type Edge = {
  v: [number, number]; trims: number[]; directed: Set<number>;
  curve: { a: V3; b: V3 } | { c: V3; x: V3; y: V3; z: V3; r: number; sweep: number };
};
type Use = { edge: number; reversed: boolean; points: V3[] };

const TOL = 1e-3;
const SEGMENTS = 32;
const TAU = 2 * Math.PI;
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const sub = (a: V3, b: V3) => add(a, b, -1);
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3) => mul(a, 1 / Math.hypot(...a));
const mod = (a: number, n: number) => ((a % n) + n) % n;
const axisVector = (i: number, s = 1): V3 => [i === 0 ? s : 0, i === 1 ? s : 0, i === 2 ? s : 0];
const isPlane = (s: Surface): s is Plane => 'n' in s;

const height = (s: Rev, p: V3) => dot(sub(p, s.o), s.axis);
const radial = (s: Rev, p: V3) => add(sub(p, s.o), s.axis, -height(s, p));
// Unwrapped around the middle of the sector, so both of its ends come out next to a0 and a1.
function angle(s: Rev, p: V3) {
  const d = sub(p, s.o);
  const mid = (s.a0 + s.a1) / 2;
  return mid + mod(Math.atan2(dot(d, s.ey), dot(d, s.ex)) - mid + Math.PI, TAU) - Math.PI;
}
const revNormal = (s: Rev, p: V3) => unit(add(unit(radial(s, p)), s.axis, -s.slope));
const onSurface = (s: Surface, p: V3) => isPlane(s)
  ? Math.abs(dot(sub(p, s.o), s.n)) < TOL
  : Math.abs(Math.hypot(...radial(s, p)) - s.r - s.slope * height(s, p)) < TOL;
function project(s: Surface, p: V3): V3 {
  if (isPlane(s)) return add(p, s.n, -dot(sub(p, s.o), s.n));
  const w = radial(s, p);
  const rho = Math.hypot(...w);
  return add(p, w, (s.r + s.slope * height(s, p) - rho) / rho);
}

// Coaxial holes drilled from one point, as one revolved tool: [depth, radius] along the drilling direction.
function holeTools(part: Part) {
  const groups = new Map<string, NonNullable<Part['holes']>>();
  for (const hole of part.holes ?? []) {
    const key = `${hole.at}|${hole.axis}|${hole.dir}`;
    groups.set(key, [...groups.get(key) ?? [], hole]);
  }
  return [...groups.values()].map(holes => {
    const { at, axis, dir } = holes[0];
    const profile: V2[] = [];
    for (const hole of holes.sort((a, b) => a.depth - b.depth)) {
      const taper = hole.angle ? Math.tan(hole.angle * Math.PI / 360) : 0;
      const [from, radius] = profile.at(-1) ?? [0, Infinity];
      if (Math.abs(hole.diameter / 2 - from * taper - radius) > 1e-9) profile.push([from, hole.diameter / 2 - from * taper]);
      profile.push([hole.depth, hole.diameter / 2 - hole.depth * taper]);
    }
    const end = at[axis] + dir * profile.at(-1)![0];
    return { at, axis, dir, profile, through: end < 1e-6 || end > part.size[axis] - 1e-6 };
  });
}

function surfacesOf(part: Part, tools: ReturnType<typeof holeTools>) {
  const planes: Plane[] = [];
  const revs: Rev[] = [];
  let id = 0;
  const prism = (points: Vertex[], eu: V3, ev: V3, ew: V3) => points.forEach(([x, y, bulge], i) => {
    const [qx, qy] = points[(i + 1) % points.length];
    const at = (u: number, v: number) => add(mul(eu, u), ev, v);
    if (Math.hypot(qx - x, qy - y) < 1e-9) return;
    if (!bulge) return planes.push({ o: at(x, y), n: unit(at(qy - y, x - qx)) });
    const sweep = 4 * Math.atan(bulge);
    const k = 0.5 / Math.tan(sweep / 2);
    const [cx, cy] = [x + (qx - x) / 2 - (qy - y) * k, y + (qy - y) / 2 + (qx - x) * k];
    const start = Math.atan2(y - cy, x - cx);
    revs.push({ o: at(cx, cy), axis: ew, ex: eu, ey: ev, r: Math.hypot(x - cx, y - cy), slope: 0, a0: Math.min(start, start + sweep), a1: Math.max(start, start + sweep), id: id++ });
  });
  const box = (min: V3, max: V3) => {
    for (let i = 0; i < 3; i++) planes.push({ o: min, n: axisVector(i) }, { o: max, n: axisVector(i) });
  };

  box([0, 0, 0], part.size);
  if (part.profile?.plane === 'xz') prism(part.profile.points, [1, 0, 0], [0, 0, 1], [0, 1, 0]);
  if (part.profile?.plane === 'yz') prism(part.profile.points, [0, 1, 0], [0, 0, 1], [1, 0, 0]);
  for (const { points } of part.profileCuts ?? []) prism(points, [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  for (const cut of part.cuts) box(cut.min, cut.max);
  for (const { at, axis, dir, profile, through } of tools) {
    // Where Manifold's rotation of a tool revolved around z puts its x and y.
    const [ex, ey]: V3[] = axis === 2 ? [[1, 0, 0], [0, 1, 0]] : axis === 1 ? [[1, 0, 0], [0, 0, -1]] : [[0, 0, -1], [0, 1, 0]];
    const n = axisVector(axis);
    profile.forEach(([d0, r0], i) => {
      const [d1, r1] = profile[i + 1] ?? [d0, through ? r0 : 0];
      if (d1 === d0) return r1 !== r0 && planes.push({ o: add(at, n, dir * d0), n });
      const taper = (r1 - r0) / (d1 - d0);
      for (const a0 of [0, Math.PI]) revs.push({ o: at, axis: n, ex, ey, r: r0 - taper * d0, slope: dir * taper, a0, a1: a0 + Math.PI, id });
      id++;
    });
  }
  return [...revs, ...planes];
}

function cutHoles(api: ManifoldToplevel, part: Part, tools: ReturnType<typeof holeTools>) {
  let solid = makeSolid(api, { ...part, holes: [] });
  for (const { at, axis, dir, profile, through } of tools) {
    // Overshoots the entry face, and the far one when it goes through, so no tool face lands on the part's.
    const outline: V2[] = [[-1, profile[0][1]], ...profile, ...through ? [[profile.at(-1)![0] + 1, profile.at(-1)![1]] as V2] : []];
    const points: V2[] = [[0, -dir], ...outline.map(([d, r]): V2 => [r, dir * d]), [0, dir * outline.at(-1)![0]]];
    const section = new api.CrossSection([dir > 0 ? points : points.reverse()]);
    const revolved = api.Manifold.revolve(section, SEGMENTS);
    const rotated = axis === 2 ? revolved : revolved.rotate(axis ? [-90, 0, 0] : [0, 90, 0]);
    const tool = rotated.translate(at);
    const previous: Manifold = solid;
    solid = previous.subtract(tool);
    for (const used of new Set([section, revolved, rotated, tool, previous])) used.delete();
  }
  return solid;
}

class Writer {
  private bytes = new Uint8Array(4096);
  private view = new DataView(this.bytes.buffer);
  private length = 0;
  private grow(n: number) {
    if (this.length + n <= this.bytes.length) return;
    const bytes = new Uint8Array(Math.max(this.bytes.length * 2, this.length + n));
    bytes.set(this.bytes);
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer);
  }
  u8(...values: number[]) { this.grow(values.length); for (const v of values) this.bytes[this.length++] = v; }
  i32(...values: number[]) { this.grow(4 * values.length); for (const v of values) { this.view.setInt32(this.length, v, true); this.length += 4; } }
  f64(...values: number[]) { this.grow(8 * values.length); for (const v of values) { this.view.setFloat64(this.length, v, true); this.length += 8; } }
  ints(values: number[]) { this.i32(values.length, ...values); }
  zeros(n: number) { this.grow(n); this.length += n; }
  // A typecode, the 64-bit length of what follows, the body, and a CRC when the typecode asks for one.
  chunk(typecode: number, body: () => void) {
    this.i32(typecode | 0);
    this.zeros(8);
    const start = this.length;
    body();
    if (typecode & 0x8000) this.i32(crc32(this.bytes.subarray(start, this.length)) | 0);
    this.view.setUint32(start - 8, this.length - start, true);
  }
  anonymous(body: () => void) { this.chunk(0x40008000, body); }
  // ON_BinaryArchive::WriteObject
  object(uuid: string, body: () => void) {
    this.chunk(0x00027ffa, () => {
      const hex = uuid.replaceAll('-', '').match(/../g)!.map(pair => parseInt(pair, 16));
      this.chunk(0x0002fffb, () => this.u8(hex[3], hex[2], hex[1], hex[0], hex[5], hex[4], hex[7], hex[6], ...hex.slice(8)));
      this.chunk(0x0002fffc, body);
      this.i32(0x80027fff | 0);
      this.zeros(8);
    });
  }
  objects<T>(items: T[], write: (item: T) => void) {
    this.anonymous(() => { this.u8(0x10); this.i32(items.length); for (const item of items) { this.i32(1); write(item); } });
  }
  records<T>(items: T[], write: (item: T, index: number) => void, version = 0x10, tail = () => {}) {
    this.anonymous(() => { this.u8(version); this.i32(items.length); items.forEach((item, i) => { this.i32(i); write(item, i); }); tail(); });
  }
  plane(o: V3, x: V3, y: V3, z: V3) { this.f64(...o, ...x, ...y, ...z, ...z, -dot(z, o)); }
  line(a: V3, b: V3, t: V2, dimension: number) {
    this.object('4ED7D4DB-E947-11d3-BFE5-0010830122F0', () => { this.u8(0x10); this.f64(...a, ...b, ...t); this.i32(dimension); });
  }
  arc(c: V3, x: V3, y: V3, z: V3, r: number, t: V2, dimension: number) {
    this.object('CF33BE2A-09B4-11d4-BFFB-0010830122F0', () => {
      this.u8(0x10);
      this.plane(c, x, y, z);
      this.f64(r, ...add(c, x, r), ...add(c, y, r), ...add(c, x, -r), ...t, ...t);
      this.i32(dimension);
    });
  }
  result() { return this.bytes.slice(0, this.length); }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return ~crc;
}

// Start, end and the points of an arc that reach furthest along each axis.
function arcExtent(c: V3, x: V3, y: V3, r: number, sweep: number) {
  const at = (a: number) => add(add(c, x, r * Math.cos(a)), y, r * Math.sin(a));
  const turning = [0, 1, 2].flatMap(i => [0, Math.PI].map(k => mod(Math.atan2(y[i], x[i]) + k, TAU)));
  return [0, sweep, ...turning.filter(a => a < sweep)].map(at);
}

export type FaceMesh = { points: V3[]; normals: V3[]; triangles: V3[] };

// The part as an openNURBS Brep object, in `place`d coordinates. `place` is a rigid motion or a reflection of the part's own frame.
// `meshes` are Manifold's triangles of each face, for viewers that only draw the render meshes stored in the file.
export function partBrep(api: ManifoldToplevel, part: Part, place: (p: V3) => V3): { bytes: Uint8Array; meshes: FaceMesh[] } {
  const tools = holeTools(part);
  const origin = place([0, 0, 0]);
  const turn = (v: V3) => sub(place(v), origin);
  const mirrored = dot(cross(turn([1, 0, 0]), turn([0, 1, 0])), turn([0, 0, 1])) < 0;
  const surfaces = surfacesOf(part, tools).map((s): Surface => {
    if (isPlane(s)) return { o: place(s.o), n: turn(s.n) };
    const [axis, ex, ey] = [turn(s.axis), turn(s.ex), turn(s.ey)];
    // openNURBS turns a revolution right-handed around its axis.
    return dot(cross(ex, ey), axis) > 0 ? { ...s, o: place(s.o), axis, ex, ey } : { ...s, o: place(s.o), axis, ex, ey: mul(ey, -1), a0: -s.a1, a1: -s.a0 };
  });

  const solid = cutHoles(api, part, tools);
  const mesh = solid.getMesh();
  solid.delete();
  const points: V3[] = [];
  const welded = new Map<string, number>();
  const vertexOf = Array.from({ length: mesh.numVert }, (_, i) => {
    const raw = [...mesh.vertProperties.subarray(i * mesh.numProp, i * mesh.numProp + 3)] as V3;
    const key = raw.join();
    if (!welded.has(key)) { welded.set(key, points.length); points.push(place(raw)); }
    return welded.get(key)!;
  });
  const triangles: V3[] = [];
  for (let i = 0; i < mesh.triVerts.length; i += 3) {
    const [a, b, c] = [vertexOf[mesh.triVerts[i]], vertexOf[mesh.triVerts[i + 1]], vertexOf[mesh.triVerts[i + 2]]];
    if (a !== b && b !== c && a !== c) triangles.push(mirrored ? [a, c, b] : [a, b, c]);
  }

  // Half-edge 3t + k runs from corner k of triangle t to the next.
  const count = points.length;
  const tail = (h: number) => triangles[Math.floor(h / 3)][h % 3];
  const head = (h: number) => triangles[Math.floor(h / 3)][(h + 1) % 3];
  const next = (h: number) => h - h % 3 + (h + 1) % 3;
  const halfEdges = new Map<number, number>();
  triangles.forEach((_, t) => { for (let k = 0; k < 3; k++) halfEdges.set(tail(3 * t + k) * count + head(3 * t + k), 3 * t + k); });
  const twin = (h: number) => {
    const other = halfEdges.get(head(h) * count + tail(h));
    if (other === undefined) throw new Error(`${part.id}: open mesh`);
    return other;
  };

  const normalOf = (t: number) => cross(sub(points[triangles[t][1]], points[triangles[t][0]]), sub(points[triangles[t][2]], points[triangles[t][0]]));
  const surfaceOf = triangles.map((triangle, t) => {
    const corners = triangle.map(i => points[i]);
    const area = normalOf(t);
    if (Math.hypot(...area) < 1e-9) return -1;
    const n = unit(area);
    const middle = mul(add(add(corners[0], corners[1]), corners[2]), 1 / 3);
    const found = surfaces.findIndex(s => corners.every(p => onSurface(s, p)) && (isPlane(s)
      ? Math.abs(dot(n, s.n)) > 0.98
      : Math.abs(dot(n, revNormal(s, middle))) > 0.98 && angle(s, middle) > s.a0 && angle(s, middle) < s.a1));
    if (found < 0) throw new Error(`${part.id}: a face lies on no known surface`);
    return found;
  });
  // Slivers too thin to have a normal belong with a neighbour.
  for (let pass = 0; pass < 3 && surfaceOf.includes(-1); pass++) {
    surfaceOf.forEach((s, t) => { if (s < 0) surfaceOf[t] = Math.max(...[0, 1, 2].map(k => surfaceOf[Math.floor(twin(3 * t + k) / 3)])); });
  }

  const faceOf = new Int32Array(triangles.length).fill(-1);
  const faces: { surface: number; triangle: number }[] = [];
  triangles.forEach((_, seed) => {
    if (faceOf[seed] >= 0) return;
    faceOf[seed] = faces.length;
    const stack = [seed];
    while (stack.length) {
      const t = stack.pop()!;
      for (let k = 0; k < 3; k++) {
        const u = Math.floor(twin(3 * t + k) / 3);
        if (faceOf[u] >= 0 || surfaceOf[u] !== surfaceOf[seed]) continue;
        faceOf[u] = faces.length;
        stack.push(u);
      }
    }
    faces.push({ surface: surfaceOf[seed], triangle: seed });
  });
  const face = (h: number) => faceOf[Math.floor(h / 3)];
  const border = (h: number) => face(h) !== face(twin(h));

  const facesAt = points.map(() => new Set<number>());
  triangles.forEach((triangle, t) => triangle.forEach(i => facesAt[i].add(faceOf[t])));
  const corner = facesAt.map(set => set.size > 2);

  // Each face's borders, as loops of runs between corners, in the mesh's counter-clockwise order.
  const visited = new Set<number>();
  const loopsOf: number[][][][] = faces.map(() => []);
  for (let start = 0; start < 3 * triangles.length; start++) {
    if (visited.has(start) || !border(start)) continue;
    let loop: number[] = [];
    for (let h = start; !visited.has(h);) {
      visited.add(h);
      loop.push(h);
      h = next(h);
      while (!border(h)) h = next(twin(h));
    }
    // A closed curve with no corner on it gets one, the same seen from either side.
    if (!loop.some(h => corner[tail(h)])) corner[Math.min(...loop.map(tail))] = true;
    const first = loop.findIndex(h => corner[tail(h)]);
    loop = [...loop.slice(first), ...loop.slice(0, first)];
    const runs: number[][] = [];
    for (const h of loop) corner[tail(h)] ? runs.push([h]) : runs.at(-1)!.push(h);
    loopsOf[face(start)].push(runs);
  }

  // Corners moved from the mesh's single precision onto the surfaces that meet there, and onto the ends of their sectors.
  const vertices: V3[] = [];
  const vertexAt = new Map<number, number>();
  const vertex = (i: number) => {
    if (vertexAt.has(i)) return vertexAt.get(i)!;
    let p = points[i];
    const meeting = [...new Set([...facesAt[i]].map(f => surfaces[faces[f].surface]))].flatMap(s => {
      if (isPlane(s)) return [s];
      const end = [s.a0, s.a1].find(a => Math.abs(angle(s, p) - a) * Math.hypot(...radial(s, p)) < 10 * TOL);
      return end === undefined ? [s] : [s, { o: s.o, n: add(mul(s.ey, Math.cos(end)), s.ex, -Math.sin(end)) }];
    });
    for (let pass = 0; pass < 40; pass++) for (const s of meeting) p = project(s, p);
    vertexAt.set(i, vertices.length);
    vertices.push(p);
    return vertices.length - 1;
  };

  const edges: Edge[] = [];
  const edgeAt = new Map<number, number>();
  const useRun = (run: number[]): Use => {
    const key = (h: number) => Math.min(tail(h), head(h)) * count + Math.max(tail(h), head(h));
    const path = [...run.map(tail), head(run.at(-1)!)].map(i => points[i]);
    const known = edgeAt.get(key(run[0]));
    if (known !== undefined) return { edge: known, reversed: !edges[known].directed.has(tail(run[0]) * count + head(run[0])), points: path };
    const [a, b] = [vertex(tail(run[0])), vertex(head(run.at(-1)!))];
    const [s, t] = [surfaces[faces[face(run[0])].surface], surfaces[faces[face(twin(run[0]))].surface]];
    const revs = [s, t].filter(u => !isPlane(u)) as Rev[];
    const flat = [s, t].find(isPlane);
    const round = flat ? revs.length === 1 && Math.abs(dot(flat.n, revs[0].axis)) > 0.99 : revs[0].id !== revs[1].id;
    let curve: Edge['curve'] = { a: vertices[a], b: vertices[b] };
    if (round) {
      const rev = revs[0];
      const c = add(rev.o, rev.axis, height(rev, vertices[a]));
      const r = Math.hypot(...sub(vertices[a], c));
      const x = unit(sub(vertices[a], c));
      const z = mul(rev.axis, Math.sign(dot(cross(sub(path[0], c), sub(path[1], c)), rev.axis)));
      const y = cross(z, x);
      const to = sub(vertices[b], c);
      curve = { c, x, y, z, r, sweep: a === b ? TAU : mod(Math.atan2(dot(to, y), dot(to, x)), TAU) };
      if (path.some(p => Math.abs(Math.hypot(...sub(p, c)) - r) > 10 * TOL)) throw new Error(`${part.id}: unsupported curved edge`);
    } else {
      const along = unit(sub(vertices[b], vertices[a]));
      if (path.some(p => Math.hypot(...cross(sub(p, vertices[a]), along)) > 10 * TOL)) throw new Error(`${part.id}: unsupported edge between curved faces`);
    }
    edges.push({ v: [a, b], trims: [], directed: new Set(run.map(h => tail(h) * count + head(h))), curve });
    for (const h of run) edgeAt.set(key(h), edges.length - 1);
    return { edge: edges.length - 1, reversed: false, points: path };
  };

  const curves2: ((w: Writer) => void)[] = [];
  const trims: { edge: number; v: [number, number]; reversed: boolean; iso: number; loop: number; t: V2 }[] = [];
  const loops: { trims: number[]; outer: boolean; face: number }[] = [];
  const brepFaces: { loops: number[]; reversed: boolean; write: (w: Writer) => void }[] = [];
  const meshes: FaceMesh[] = [];
  const extent = [0, 1, 2].map(() => [Infinity, -Infinity]);
  const grow = (p: V3) => p.forEach((value, i) => { extent[i] = [Math.min(extent[i][0], value), Math.max(extent[i][1], value)]; });

  faces.forEach((f, fi) => {
    const s = surfaces[f.surface];
    const outward = unit(normalOf(f.triangle));
    const middle = mul(triangles[f.triangle].reduce((sum, i) => add(sum, points[i]), [0, 0, 0] as V3), 1 / 3);
    const n = isPlane(s) ? mul(s.n, Math.sign(dot(s.n, outward))) : revNormal(s, middle);
    const reversed = dot(n, outward) < 0;
    const least = n.reduce((best, value, i) => Math.abs(value) < Math.abs(n[best]) ? i : best, 0);
    const u = unit(add(axisVector(least), n, -n[least]));
    const v = cross(n, u);
    const o = isPlane(s) ? mul(n, dot(s.o, n)) : s.o;
    const uv = (p: V3): V2 => isPlane(s)
      ? [dot(sub(p, o), u), dot(sub(p, o), v)]
      : [Math.min(s.a1, Math.max(s.a0, angle(s, p))), height(s, p)];

    const own = triangles.filter((_, t) => faceOf[t] === fi);
    const local = new Map([...new Set(own.flat())].map((i, k) => [i, k]));
    meshes.push({
      points: [...local.keys()].map(i => points[i]),
      normals: [...local.keys()].map(i => isPlane(s) ? n : mul(revNormal(s, points[i]), reversed ? -1 : 1)),
      triangles: own.map(triangle => triangle.map(i => local.get(i)!) as V3),
    });

    const domain = [[Infinity, -Infinity], [Infinity, -Infinity]];
    const cover = (p: V2) => p.forEach((value, i) => { domain[i] = [Math.min(domain[i][0], value), Math.max(domain[i][1], value)]; });
    const pending: (() => void)[] = [];
    const faceLoops = loopsOf[fi].map(runs => {
      let uses = runs.map(useRun);
      if (reversed) uses = uses.reverse().map(use => ({ ...use, reversed: !use.reversed, points: [...use.points].reverse() }));
      const outline = uses.flatMap(use => use.points.slice(0, -1).map(uv));
      const area = outline.reduce((sum, p, i) => sum + p[0] * outline[(i + 1) % outline.length][1] - outline[(i + 1) % outline.length][0] * p[1], 0);
      const loop = loops.length;
      loops.push({ trims: [], outer: area > 0, face: fi });
      for (const use of uses) {
        const edge = edges[use.edge];
        const ends = (use.reversed ? [edge.v[1], edge.v[0]] : edge.v) as [number, number];
        const [from, to] = ends.map(i => uv(vertices[i]));
        const trim = trims.length;
        const c = edge.curve;
        if ('c' in c && isPlane(s)) {
          // An arc curve only turns counter-clockwise around its plane, so a clockwise one sits on the flipped plane.
          const ccw = dot(c.z, n) > 0 !== use.reversed;
          const centre = uv(c.c);
          const start = Math.atan2(from[1] - centre[1], from[0] - centre[0]) * (ccw ? 1 : -1);
          const flip = ccw ? 1 : -1;
          const origin2: V3 = [...centre, 0];
          curves2.push(w => w.arc(origin2, [1, 0, 0], [0, flip, 0], [0, 0, flip], c.r, [start, start + c.sweep], 2));
          arcExtent(origin2, [Math.cos(start), Math.sin(start) * flip, 0], [-Math.sin(start), Math.cos(start) * flip, 0], c.r, c.sweep).forEach(p => cover([p[0], p[1]]));
          trims.push({ edge: use.edge, v: ends, reversed: use.reversed, iso: 0, loop, t: [start, start + c.sweep] });
        } else {
          if ('c' in c && Math.abs(from[1] - to[1]) > TOL) throw new Error(`${part.id}: unsupported arc on a curved face`);
          curves2.push(w => w.line([...from, 0], [...to, 0], [0, 1], 2));
          cover(from);
          cover(to);
          trims.push({ edge: use.edge, v: ends, reversed: use.reversed, iso: 0, loop, t: [0, 1] });
          // Whether it runs along the surface's border is only known once the whole face has been covered.
          pending.push(() => {
            const k = from.findIndex((value, i) => Math.abs(value - to[i]) < 1e-9);
            if (k < 0) return;
            const [low, high] = domain[k];
            trims[trim].iso = Math.abs(from[k] - low) < 1e-9 ? 3 + k : Math.abs(from[k] - high) < 1e-9 ? 5 + k : 1 + k;
          });
        }
        edge.trims.push(trim);
        loops[loop].trims.push(trim);
      }
      return loop;
    });
    if (!isPlane(s)) domain[0] = [s.a0, s.a1];
    pending.forEach(set => set());
    if (faceLoops.filter(l => loops[l].outer).length !== 1) throw new Error(`${part.id}: a face without a single outline`);

    const [[u0, u1], [v0, v1]] = domain;
    brepFaces.push({
      loops: faceLoops.sort((a, b) => +loops[b].outer - +loops[a].outer), reversed,
      write: w => {
        if (isPlane(s)) return w.object('4ED7D4DF-E947-11d3-BFE5-0010830122F0', () => { w.u8(0x11); w.plane(o, u, v, n); w.f64(u0, u1, v0, v1, u0, u1, v0, v1); });
        const at = (h: number, a: number) => add(add(add(s.o, s.axis, h), s.ex, (s.r + s.slope * h) * Math.cos(a)), s.ey, (s.r + s.slope * h) * Math.sin(a));
        const start = add(mul(s.ex, Math.cos(u0)), s.ey, Math.sin(u0));
        const box = [v0, v1].flatMap(h => arcExtent(add(s.o, s.axis, h), start, cross(s.axis, start), s.r + s.slope * h, u1 - u0));
        w.object('A16220D3-163B-11d4-8000-0010830122F0', () => {
          w.u8(0x20);
          w.f64(...add(s.o, s.axis, v0), ...add(s.o, s.axis, v1), u0, u1, u0, u1);
          w.f64(...[0, 1, 2].map(i => Math.min(...box.map(p => p[i]))), ...[0, 1, 2].map(i => Math.max(...box.map(p => p[i]))));
          w.i32(0);
          w.u8(1);
          w.line(at(v0, 0), at(v1, 0), [v0, v1], 3);
        });
      },
    });
  });

  vertices.forEach(grow);
  for (const { curve } of edges) if ('c' in curve) arcExtent(curve.c, curve.x, curve.y, curve.r, curve.sweep).forEach(grow);
  const edgesAt = vertices.map(() => [] as number[]);
  edges.forEach((edge, i) => edge.v.forEach(v => edgesAt[v].push(i)));
  const span = ({ curve }: Edge): V2 => [0, 'c' in curve ? curve.sweep : Math.hypot(...sub(curve.b, curve.a))];

  const w = new Writer();
  w.object('60B5DBC5-E660-11d3-BFE4-0010830122F0', () => {
    w.u8(0x33);
    w.objects(curves2, write => write(w));
    w.objects(edges, edge => 'c' in edge.curve
      ? w.arc(edge.curve.c, edge.curve.x, edge.curve.y, edge.curve.z, edge.curve.r, span(edge), 3)
      : w.line(edge.curve.a, edge.curve.b, span(edge), 3));
    w.objects(brepFaces, f => f.write(w));
    w.records(vertices, (p, i) => { w.f64(...p); w.ints(edgesAt[i]); w.f64(0); });
    w.records(edges, (edge, i) => { w.i32(i, 0); w.f64(...span(edge)); w.i32(...edge.v); w.ints(edge.trims); w.f64(0, ...span(edge)); });
    w.records(trims, (trim, i) => {
      w.i32(i);
      w.f64(...trim.t);
      w.i32(trim.edge, ...trim.v, +trim.reversed, 2, trim.iso, trim.loop);
      w.f64(0, 0, ...trim.t);
      w.zeros(32);
      w.f64(0, 0);
    });
    w.records(loops, loop => { w.ints(loop.trims); w.i32(loop.outer ? 1 : 2, loop.face); });
    w.records(brepFaces, (f, i) => { w.ints(f.loops); w.i32(i, +f.reversed, 0); }, 0x11, () => w.zeros(16 * brepFaces.length));
    w.f64(...extent.map(e => e[0]), ...extent.map(e => e[1]));
    // No render or analysis meshes: Rhino makes its own.
    w.anonymous(() => w.zeros(brepFaces.length));
    w.anonymous(() => w.zeros(brepFaces.length));
    w.i32(1);
    w.anonymous(() => { w.i32(1, 1); w.u8(0); });
  });
  return { bytes: w.result(), meshes };
}

import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

type Edge = { axis: number; a: THREE.Vector3; b: THREE.Vector3 };
type Snap = { faces: Map<string, Float32Array>; edges: Edge[]; corners: THREE.Vector3[] };
type Target = {
  kind: 'face' | 'edge' | 'corner';
  point: THREE.Vector3;
  // Directions a measure starting here may run along.
  dirs: THREE.Vector3[];
  along?: THREE.Vector3;
  segment?: [THREE.Vector3, THREE.Vector3];
  face?: { mesh: THREE.Mesh; positions: Float32Array };
};
type Live = { anchor: THREE.Vector3; end: THREE.Vector3; target: THREE.Vector3; value: number; exact: boolean };

const BLUE = '#1f6fff';
const q = (v: number) => Math.round(v * 100);
const vkey = (p: THREE.Vector3) => `${q(p.x)},${q(p.y)},${q(p.z)}`;
const snaps = new WeakMap<THREE.BufferGeometry, Snap>();

// Boards are axis-aligned in their own frame: only axis-aligned faces and the edges between
// them are kept, and a rounded corner is replaced by the corner its two straight edges would form.
function snapOf(geometry: THREE.BufferGeometry): Snap {
  const cached = snaps.get(geometry);
  if (cached) return cached;
  const pos = geometry.getAttribute('position').array as Float32Array;
  const faceLists = new Map<string, number[]>();
  const curved = new Set<string>();
  const shared = new Map<string, { faces: string[]; a: number; b: number }>();
  const key = (i: number) => `${q(pos[i])},${q(pos[i + 1])},${q(pos[i + 2])}`;
  const [ab, ac, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let t = 0; t < pos.length; t += 9) {
    ab.set(pos[t + 3] - pos[t], pos[t + 4] - pos[t + 1], pos[t + 5] - pos[t + 2]);
    ac.set(pos[t + 6] - pos[t], pos[t + 7] - pos[t + 1], pos[t + 8] - pos[t + 2]);
    if (n.crossVectors(ab, ac).lengthSq() < 1e-12) continue;
    n.normalize();
    const axis = [0, 1, 2].find(i => Math.abs(n.getComponent(i)) > 0.999);
    const face = axis === undefined ? '' : `${axis}${n.getComponent(axis) > 0 ? '+' : '-'}${q(pos[t + axis])}`;
    const keys = [key(t), key(t + 3), key(t + 6)];
    if (!face) keys.forEach(k => curved.add(k));
    else {
      let list = faceLists.get(face);
      if (!list) faceLists.set(face, list = []);
      for (let i = 0; i < 9; i++) list.push(pos[t + i]);
    }
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const id = keys[i] < keys[j] ? `${keys[i]}|${keys[j]}` : `${keys[j]}|${keys[i]}`;
      let use = shared.get(id);
      if (!use) shared.set(id, use = { faces: [], a: t + i * 3, b: t + j * 3 });
      use.faces.push(face);
    }
  }

  const lines = new Map<string, { axis: number; at: number[]; spans: [number, number][] }>();
  for (const { faces: [f, g], a, b } of shared.values()) {
    if (!f || !g || f[0] === g[0]) continue;
    const axis = 3 - Number(f[0]) - Number(g[0]);
    const at = [pos[a], pos[a + 1], pos[a + 2]];
    const id = `${axis}:${at.map((v, i) => i === axis ? '' : q(v)).join(',')}`;
    let line = lines.get(id);
    if (!line) lines.set(id, line = { axis, at, spans: [] });
    line.spans.push([Math.min(pos[a + axis], pos[b + axis]), Math.max(pos[a + axis], pos[b + axis])]);
  }
  const edges: Edge[] = [];
  for (const { axis, at, spans } of lines.values()) {
    spans.sort((s, t) => s[0] - t[0]);
    const merged: [number, number][] = [];
    for (const span of spans) {
      const last = merged[merged.length - 1];
      if (last && span[0] <= last[1] + 0.01) last[1] = Math.max(last[1], span[1]);
      else merged.push([span[0], span[1]]);
    }
    for (const [t0, t1] of merged) {
      const a = new THREE.Vector3().fromArray(at).setComponent(axis, t0);
      edges.push({ axis, a, b: a.clone().setComponent(axis, t1) });
    }
  }

  const corners = new Map<string, THREE.Vector3>();
  const loose: { p: THREE.Vector3; axis: number; out: number }[] = [];
  for (const e of edges) for (const [p, out] of [[e.a, -1], [e.b, 1]] as const) {
    if (curved.has(vkey(p))) loose.push({ p, axis: e.axis, out });
    else corners.set(vkey(p), p);
  }
  const moves: [THREE.Vector3, number, number][] = [];
  for (const e of loose) {
    let reach = Infinity;
    let to = 0;
    for (const f of loose) {
      if (f.axis === e.axis) continue;
      const third = 3 - e.axis - f.axis;
      if (Math.abs(e.p.getComponent(third) - f.p.getComponent(third)) > 0.01) continue;
      const k = (f.p.getComponent(e.axis) - e.p.getComponent(e.axis)) * e.out;
      const l = (e.p.getComponent(f.axis) - f.p.getComponent(f.axis)) * f.out;
      if (k < 0.01 || k >= reach || Math.abs(k - l) > 0.02) continue;
      reach = k;
      to = f.p.getComponent(e.axis);
    }
    if (reach < Infinity) moves.push([e.p, e.axis, to]);
  }
  for (const [p, axis, to] of moves) p.setComponent(axis, to);
  for (const { p } of loose) corners.set(vkey(p), p);

  const snap = { faces: new Map([...faceLists].map(([id, list]) => [id, new Float32Array(list)])), edges, corners: [...corners.values()] };
  snaps.set(geometry, snap);
  return snap;
}

function measureTo(start: Target, t: Target): Live | null {
  const anchor = start.segment ? new THREE.Line3(...start.segment).closestPointToPoint(t.point, true, new THREE.Vector3()) : start.point;
  const delta = t.point.clone().sub(anchor);
  const length = (d: THREE.Vector3) => Math.abs(delta.dot(d));
  const fixed = (d: THREE.Vector3) => t.kind === 'corner' || (t.kind === 'face' ? Math.abs(d.dot(t.dirs[0])) > 0.9999 : Math.abs(d.dot(t.along!)) < 0.01);
  const snapped = start.dirs.filter(d => fixed(d) && length(d) > 0.005);
  const dir = (snapped.length ? snapped : start.dirs).reduce((best, d) => length(d) > length(best) ? d : best);
  const value = delta.dot(dir);
  if (Math.abs(value) < 0.005) return null;
  return { anchor, end: anchor.clone().addScaledVector(dir, value), target: t.point, value: Math.abs(value), exact: snapped.length > 0 };
}

export function createMeasure(o: {
  scene: THREE.Scene; camera: THREE.Camera; canvas: HTMLElement; overlay: HTMLElement;
  meshes: () => THREE.Mesh[]; floor: () => boolean; format: (value: number) => string;
}) {
  const raycaster = new THREE.Raycaster();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const unit = new LineGeometry().setPositions([0, 0, 0, 0, 0, 1]);
  const materials: LineMaterial[] = [];
  const pins: { element: HTMLElement; at: THREE.Vector3 | null }[] = [];

  function fatLine(width: number) {
    const material = new LineMaterial({ color: BLUE, linewidth: width, depthTest: false, transparent: true });
    materials.push(material);
    const line = new Line2(unit, material);
    line.renderOrder = 10;
    line.frustumCulled = false;
    line.visible = false;
    o.scene.add(line);
    return line;
  }
  function place(line: Line2, a: THREE.Vector3, b: THREE.Vector3) {
    line.position.copy(a);
    line.scale.z = Math.max(a.distanceTo(b), 1e-4);
    line.lookAt(b);
    line.visible = true;
  }
  function pin(className: string) {
    const element = document.createElement('div');
    element.className = className;
    element.hidden = true;
    o.overlay.append(element);
    const entry = { element, at: null as THREE.Vector3 | null };
    pins.push(entry);
    return entry;
  }
  const disc: THREE.BufferGeometry = new THREE.CircleGeometry(35, 32).rotateX(-Math.PI / 2);
  function marker() {
    const face = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: BLUE, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    face.matrixAutoUpdate = false;
    face.visible = false;
    face.renderOrder = 9;
    o.scene.add(face);
    const edge = fatLine(4);
    const dot = pin('measure-dot');
    let shown: Float32Array | null = null;
    let own: THREE.BufferGeometry | null = null;
    return (t: Target | null) => {
      face.visible = edge.visible = false;
      dot.at = t?.kind === 'corner' ? t.point : null;
      if (t?.kind === 'edge') place(edge, ...t.segment!);
      if (t?.kind !== 'face') return;
      face.visible = true;
      if (!t.face) {
        face.geometry = disc;
        face.matrix.makeTranslation(t.point.x, t.point.y + 0.5, t.point.z);
      } else {
        if (shown !== t.face.positions) {
          own?.dispose();
          shown = t.face.positions;
          own = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(shown, 3));
        }
        face.geometry = own!;
        face.matrix.copy(t.face.mesh.matrixWorld);
      }
      face.matrixWorldNeedsUpdate = true;
    };
  }
  const showStart = marker();
  const showEnd = marker();
  const showHover = marker();
  const dimension = fatLine(2.5);
  const extension = fatLine(1);
  const label = pin('measure-label');

  let active = false;
  let start: Target | null = null;
  let end: Target | null = null;
  let hover: Target | null = null;
  let live: Live | null = null;

  function pick(event: PointerEvent): Target | null {
    const rect = o.canvas.getBoundingClientRect();
    const [mx, my] = [event.clientX - rect.left, event.clientY - rect.top];
    raycaster.setFromCamera(new THREE.Vector2(mx / rect.width * 2 - 1, -my / rect.height * 2 + 1), o.camera);
    const ray = raycaster.ray;
    const meshes = o.meshes();
    const hit = raycaster.intersectObjects(meshes, false)[0];
    const floorPoint = o.floor() ? ray.intersectPlane(floorPlane, new THREE.Vector3()) : null;
    const floorDistance = floorPoint ? floorPoint.distanceTo(ray.origin) : Infinity;
    const limit = Math.min(hit?.distance ?? Infinity, floorDistance) + 2;
    const scratch = new THREE.Vector3();
    const pixels = (p: THREE.Vector3) => {
      const depth = scratch.copy(p).sub(ray.origin).dot(ray.direction);
      if (depth < 0 || depth > limit) return Infinity;
      scratch.copy(p).project(o.camera);
      return Math.hypot((scratch.x + 1) / 2 * rect.width - mx, (1 - scratch.y) / 2 * rect.height - my);
    };
    const axes = (mesh: THREE.Mesh) => [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(mesh.matrixWorld, i).normalize());

    let best: Target | null = null;
    let near = 10;
    for (const mesh of meshes) for (const corner of snapOf(mesh.geometry).corners) {
      const p = corner.clone().applyMatrix4(mesh.matrixWorld);
      const d = pixels(p);
      if (d >= near) continue;
      near = d;
      best = { kind: 'corner', point: p, dirs: axes(mesh) };
    }
    if (best) return best;
    near = 7;
    const p = new THREE.Vector3();
    for (const mesh of meshes) for (const edge of snapOf(mesh.geometry).edges) {
      const a = edge.a.clone().applyMatrix4(mesh.matrixWorld);
      const b = edge.b.clone().applyMatrix4(mesh.matrixWorld);
      ray.distanceSqToSegment(a, b, undefined, p);
      const d = pixels(p);
      if (d >= near) continue;
      near = d;
      const dirs = axes(mesh);
      best = { kind: 'edge', point: p.clone(), segment: [a, b], along: dirs[edge.axis], dirs: dirs.filter((_, i) => i !== edge.axis) };
    }
    if (best) return best;
    if (hit && hit.distance <= floorDistance) {
      const mesh = hit.object as THREE.Mesh;
      const normal = hit.face!.normal;
      const axis = [0, 1, 2].find(i => Math.abs(normal.getComponent(i)) > 0.999);
      if (axis === undefined) return null;
      const at = mesh.geometry.getAttribute('position').getComponent(hit.face!.a, axis);
      const positions = snapOf(mesh.geometry).faces.get(`${axis}${normal.getComponent(axis) > 0 ? '+' : '-'}${q(at)}`);
      if (!positions) return null;
      return { kind: 'face', point: hit.point, dirs: [axes(mesh)[axis]], face: { mesh, positions } };
    }
    return floorPoint && { kind: 'face', point: floorPoint, dirs: [new THREE.Vector3(0, 1, 0)] };
  }

  function refresh() {
    showStart(start);
    showEnd(end);
    showHover(active ? hover : null);
    dimension.visible = extension.visible = false;
    label.at = null;
    if (!live) return;
    place(dimension, live.anchor, live.end);
    if (live.end.distanceTo(live.target) > 0.5) place(extension, live.end, live.target);
    label.at = live.anchor.clone().lerp(live.end, 0.5);
    label.element.textContent = live.exact ? o.format(live.value) : `≈ ${o.format(Math.round(live.value))}`;
  }
  function clear() {
    start = end = hover = live = null;
    refresh();
  }

  let down = new THREE.Vector2();
  o.canvas.addEventListener('pointerdown', event => { down.set(event.clientX, event.clientY); });
  o.canvas.addEventListener('pointermove', event => {
    if (!active || event.buttons) return;
    hover = pick(event);
    if (start && !end) live = hover && measureTo(start, hover);
    refresh();
  });
  o.canvas.addEventListener('pointerleave', () => {
    if (!active) return;
    hover = null;
    if (start && !end) live = null;
    refresh();
  });
  o.canvas.addEventListener('pointerup', event => {
    if (!active || event.button !== 0 || down.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 5) return;
    const target = pick(event);
    if (start && !end) {
      const measured = target && measureTo(start, target);
      if (!measured?.exact) return;
      live = measured;
      end = target;
    } else {
      start = target;
      end = live = null;
    }
    hover = null;
    refresh();
  });
  window.addEventListener('keydown', event => { if (active && event.key === 'Escape') clear(); });

  return {
    get active() { return active; },
    clear,
    toggle(on: boolean) {
      active = on;
      o.canvas.style.cursor = on ? 'crosshair' : '';
      clear();
    },
    update() {
      const [width, height] = [o.canvas.clientWidth, o.canvas.clientHeight];
      for (const material of materials) material.resolution.set(width, height);
      const s = new THREE.Vector3();
      for (const { element, at } of pins) {
        element.hidden = !at || s.copy(at).project(o.camera).z > 1;
        if (element.hidden) continue;
        element.style.left = `${(s.x + 1) / 2 * width}px`;
        element.style.top = `${(1 - s.y) / 2 * height}px`;
      }
    },
  };
}

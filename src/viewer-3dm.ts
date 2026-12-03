import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Rhino3dmLoader } from 'three/examples/jsm/loaders/3DMLoader.js';

const DEFAULT_URL = '/example-drawings/' + encodeURIComponent('P-241A 2026-11-18 llit transport hip.3dm');

type RhinoLayer = { fullPath: string; color: { r: number; g: number; b: number }; visible: boolean };

const view = document.getElementById('view')!;
const layersEl = document.getElementById('layers')!;
const statusEl = document.getElementById('status')!;
const edgesEl = document.getElementById('edges') as HTMLInputElement;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x171c20);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10000);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);

const loader = new Rhino3dmLoader().setLibraryPath('https://cdn.jsdelivr.net/npm/rhino3dm@8.4.0/');

let model: THREE.Object3D | undefined;
const edgeLines: THREE.LineSegments[] = [];

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => {
  sun.position.copy(camera.position);
  controls.update();
  renderer.render(scene, camera);
});

edgesEl.onchange = () => edgeLines.forEach((l) => (l.visible = edgesEl.checked));

function fit(obj: THREE.Object3D) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3()).length();
  const center = box.getCenter(new THREE.Vector3());
  controls.target.copy(center);
  camera.position.copy(center).add(new THREE.Vector3(1, -1.2, 0.8).normalize().multiplyScalar(size * 0.9));
  camera.near = size / 1000;
  camera.far = size * 20;
  camera.updateProjectionMatrix();
}

function show(obj: THREE.Object3D, name: string) {
  if (model) scene.remove(model);
  model = obj;
  edgeLines.length = 0;
  const layers: RhinoLayer[] = obj.userData.layers ?? [];
  const byLayer = new Map<number, THREE.Object3D[]>();

  obj.traverse((o) => {
    const idx: number = o.userData.attributes?.layerIndex ?? -1;
    if (o.parent === obj) byLayer.set(idx, [...(byLayer.get(idx) ?? []), o]);
    const c = layers[idx]?.color;
    const color = c ? new THREE.Color(c.r / 255, c.g / 255, c.b / 255) : new THREE.Color(0xcccccc);
    if (o instanceof THREE.Mesh) {
      o.material = new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), new THREE.LineBasicMaterial({ color: 0x0b0e10 }));
      e.visible = edgesEl.checked;
      o.add(e);
      edgeLines.push(e);
    }
    if (o instanceof THREE.Line && !(o instanceof THREE.LineSegments && edgeLines.includes(o))) {
      o.material = new THREE.LineBasicMaterial({ color });
    }
  });

  layersEl.replaceChildren();
  layers.forEach((layer, i) => {
    const objs = byLayer.get(i) ?? [];
    const depth = layer.fullPath.split('::').length - 1;
    const row = document.createElement('label');
    row.style.paddingLeft = `${depth * 14}px`;
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = objs.every((o) => o.visible);
    cb.onchange = () => {
      const prefix = layer.fullPath;
      layers.forEach((l, j) => {
        if (l.fullPath !== prefix && !l.fullPath.startsWith(prefix + '::')) return;
        (byLayer.get(j) ?? []).forEach((o) => (o.visible = cb.checked));
        const other = layersEl.children[j]?.querySelector('input');
        if (other) other.checked = cb.checked;
      });
    };
    const { r, g, b } = layer.color;
    row.append(cb, Object.assign(document.createElement('span'), { className: 'sw', style: `background: rgb(${r},${g},${b})` }), `${layer.fullPath.split('::').pop()} (${objs.length})`);
    layersEl.append(row);
  });

  scene.add(obj);
  fit(obj);
  statusEl.textContent = `${name} · units: ${obj.userData.settings?.modelUnitSystem?.name ?? '?'}`;
}

async function load(url: string, name: string) {
  statusEl.textContent = `loading ${name}…`;
  try {
    show(await loader.loadAsync(url), name);
  } catch (err) {
    statusEl.textContent = `failed: ${err}`;
  }
}

function loadFile(file: File) {
  const url = URL.createObjectURL(file);
  load(url, file.name).finally(() => URL.revokeObjectURL(url));
}

(document.getElementById('file') as HTMLInputElement).onchange = (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) loadFile(f);
};
addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('dragging');
});
addEventListener('dragleave', () => document.body.classList.remove('dragging'));
addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const f = e.dataTransfer?.files[0];
  if (f) loadFile(f);
});

load(DEFAULT_URL, 'P-241A 2026-11-18 llit transport hip.3dm');

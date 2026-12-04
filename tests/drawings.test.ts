import assert from 'node:assert/strict';
import { test } from 'node:test';
import Module from 'manifold-3d';
import { defaults, makeParts } from '../src/model';
import { drawingSheets, featureKey, sheetSvg, textWidth } from '../src/drawings';
import { makeSolid } from '../src/solids';
import { overwriteGetLocale, type Locale } from '../src/paraglide/runtime.js';

const api = await Module();
api.setup();
let locale: Locale = 'en';
overwriteGetLocale(() => locale);

test('sheets cover every instance and merge identical and mirrored boards', () => {
  const parts = makeParts(defaults);
  const sheets = drawingSheets(api, parts);
  assert.equal(sheets.length, 14);
  assert.deepEqual(sheets.flatMap(s => s.members.map(p => p.id)).sort(), parts.map(p => p.id).sort());
  const side = sheets.find(s => s.members.some(p => p.id === 'side-right'))!;
  assert.deepEqual(side.members.map(p => p.id), ['side-left', 'side-right']);
  assert.equal(side.mirrored.length, 1);
  assert.deepEqual(sheets.filter(s => s.title.startsWith('Drawer front')).map(s => s.members.length), [2, 2]);
  assert.equal(sheets.find(s => s.title === 'Drawer side')!.members.length, 8);
  assert.equal(sheets.find(s => s.title === 'Drawer bottom')!.members.length, 4);
  for (const sheet of sheets) {
    assert.ok(sheet.width >= sheet.height, sheet.title);
    assert.ok(sheet.grooves.every(g => g.face !== 'far'), sheet.title);
  }
});

test('outlines and groove depths reconstruct the volume of each solid', () => {
  for (const sheet of drawingSheets(api, makeParts(defaults))) {
    const area = sheet.outline.reduce((sum, polygon) => sum + polygon.reduce((a, [x, y], i) => {
      const [nx, ny] = polygon[(i + 1) % polygon.length];
      return a + (x * ny - nx * y) / 2;
    }, 0), 0);
    const grooveVolume = sheet.grooves.reduce((sum, { rect: [u0, v0, u1, v1], depth, face }) =>
      sum + (u1 - u0) * (v1 - v0) * depth * (face === 'both' ? 2 : 1), 0);
    // Overlapping holes make the volume ambiguous; hole coverage is checked separately.
    const solid = makeSolid(api, { ...sheet.members[0], holes: [] });
    try {
      assert.ok(Math.abs(Math.abs(area) * sheet.thickness - grooveVolume - solid.volume()) < 0.01, sheet.title);
    } finally { solid.delete(); }
  }
});

test('sheets follow applied dimensions and render to scale on A3', () => {
  const params = { ...defaults, Dl: 45, Dtol: 4, L: 1200 };
  const sheets = drawingSheets(api, makeParts(params));
  assert.equal(sheets.find(s => s.id === 'door-left')!.width, (params.L - 2 * params.T1 - 3 * params.Dtol) / 2);
  for (let i = 0; i < sheets.length; i++) {
    assert.ok([1, 2, 2.5, 3, 4, 5, 10, 20].includes(sheets[i].scale));
    assert.ok(sheets[i].width / sheets[i].scale < 390, sheets[i].title);
    const svg = sheetSvg(sheets[i], i, sheets.length);
    assert.ok(svg.includes('viewBox="0 0 420 297"'));
    assert.ok(svg.includes(`1:${String(sheets[i].scale).replace('.', ',')}`));
    assert.ok(!svg.includes('NaN') && !svg.includes('Infinity'));
  }
});

test('sheets render in Catalan', () => {
  locale = 'ca';
  try {
    const sheets = drawingSheets(api, makeParts(defaults));
    const svg = sheetSvg(sheets.find(s => s.id === 'side-left')!, 0, sheets.length);
    for (const text of ['Lateral', 'ESCALA', 'GRUIX', '(2:1)']) assert.ok(svg.includes(text), text);
    assert.ok(sheets.some(s => s.title === 'Frontal de calaix A'));
  } finally { locale = 'en'; }
});

test('every hole appears on its sheet and has a reference with a hole table row', () => {
  for (const sheet of drawingSheets(api, makeParts(defaults))) {
    const holes = sheet.members[0].holes ?? [];
    assert.equal(sheet.faceHoles.length + sheet.edgeHoles.length, holes.length, sheet.title);
    for (const hole of [...sheet.faceHoles, ...sheet.edgeHoles]) assert.ok(sheet.holeRefs[featureKey(hole)], sheet.title);
    assert.deepEqual([...new Set(Object.values(sheet.holeRefs))].sort(), sheet.holeList.map(r => r.ref).sort(), sheet.title);
  }
});

test('hole table rows give the entry point and ISO 15786 designation of each hole', () => {
  const sheets = drawingSheets(api, makeParts(defaults));
  const rows = sheets.flatMap(s => s.holeList.map(r => r.cells.map(c => c.join(' / ')).join(' | ')));
  assert.ok(rows.includes('60 | 60 | 0 | Ø9 × 90° / Ø4,5'));
  assert.ok(rows.includes('461,5 | 80 | 0 | Ø10 × 12'));
  assert.ok(rows.includes('0 | 80 | 7 | Ø8 × 28'));
  assert.ok(rows.includes('28 | 80 | 0 | Ø12 × 10,5'));
  assert.ok(rows.includes('106 | 32 | 0 | Ø3 × 11'));
  assert.ok(rows.includes('60 | 17 | 0 | Ø8'));
  assert.ok(!sheets.find(s => s.id === 'desk')!.holeList.length);
  const top = sheets.find(s => s.id === 'top-board')!;
  assert.ok(top.holeList.every(r => /^[A-HJ-NPR-Z]+\d*$/.test(r.ref)));
  assert.equal(new Set(top.holeList.map(r => r.cells[3].join())).size, new Set(top.holeList.map(r => r.ref.replace(/\d+$/, ''))).size);
  assert.equal(new Set(top.holeList.map(r => r.ref)).size, top.holeList.length);
});

type Box = [number, number, number, number];
function svgShapes(svg: string) {
  const num = (s: string) => Number(s);
  const texts: { box: Box; text: string }[] = [];
  for (const [, attrs, content] of svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)) {
    const get = (k: string) => attrs.match(new RegExp(`${k}="([^"]*)"`))?.[1];
    const [x, y, size] = [num(get('x')!), num(get('y')!), num(get('font-size')!)];
    const text = content.replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const w = textWidth(text, size), anchor = get('text-anchor') ?? 'start';
    const a = anchor === 'start' ? 0 : anchor === 'middle' ? w / 2 : w;
    // Cap height and descender of the rendered glyphs, slightly inside the advance box.
    const [up, down] = [size * 0.72, text.match(/[gjpqy,;()]/) ? size * 0.2 : 0];
    texts.push({ text, box: get('transform') ? [x - up, y - w + a, x + down, y + a] : [x - a, y - up, x - a + w, y + down] });
  }
  const segments: Box[] = [];
  for (const [, x1, y1, x2, y2] of svg.matchAll(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)) segments.push([num(x1), num(y1), num(x2), num(y2)]);
  for (const [, d] of svg.matchAll(/<path d="([^"]+)"/g)) {
    for (const sub of d.split('M').filter(Boolean)) {
      const points = sub.replace(/Z/g, '').trim().split(/\s*L/).map(p => p.trim().split(',').map(num));
      points.forEach((p, i) => { const q = points[(i + 1) % points.length]; segments.push([p[0], p[1], q[0], q[1]]); });
    }
  }
  const circles = [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g)].map(([, x, y, r]) => [num(x), num(y), num(r)]);
  return { texts, segments, circles };
}

function crosses([x1, y1, x2, y2]: Box, [bx0, by0, bx1, by1]: Box) {
  let [t0, t1] = [0, 1];
  const [dx, dy] = [x2 - x1, y2 - y1];
  for (const [p, q] of [[-dx, x1 - bx0], [dx, bx1 - x1], [-dy, y1 - by0], [dy, by1 - y1]]) {
    if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
    if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
    if (t0 > t1) return false;
  }
  return true;
}

export function collisions(svg: string) {
  const { texts, segments, circles } = svgShapes(svg);
  const [w, h] = svg.match(/viewBox="0 0 (\S+) (\S+)"/)!.slice(1).map(Number);
  const shrink = ([a, b, c, d]: Box, k = 0.15): Box => [a + k, b + k, c - k, d - k];
  const problems: string[] = [];
  texts.forEach(({ box, text }, i) => {
    const inner = shrink(box);
    if (box[0] < 20 || box[2] > w - 10 || box[1] < 10 || box[3] > h - 10) problems.push(`"${text}" leaves the frame`);
    texts.slice(i + 1).forEach(other => {
      const o = shrink(other.box);
      if (inner[0] < o[2] && o[0] < inner[2] && inner[1] < o[3] && o[1] < inner[3]) problems.push(`"${text}" overlaps "${other.text}"`);
    });
    if (segments.some(s => crosses(s, inner))) problems.push(`"${text}" is crossed by a line`);
    if (circles.some(([x, y, r]) => Math.hypot(Math.max(inner[0] - x, 0, x - inner[2]), Math.max(inner[1] - y, 0, y - inner[3])) < r)) problems.push(`"${text}" touches a circle`);
  });
  return problems;
}

const variants = [
  defaults,
  { ...defaults, L: 1400, D: 420, Hd: 140 },
  { ...defaults, L: 700, D: 280, H: 700 },
  { ...defaults, Dl: 45, Dtol: 4, L: 1200 },
  { ...defaults, H: 1100, Hd: 160, T1: 25 },
];

test('no text on any sheet overlaps other text, lines or holes, in both locales', () => {
  for (const loc of ['en', 'ca'] as const) {
    locale = loc;
    try {
      for (const params of variants) {
        const sheets = drawingSheets(api, makeParts(params));
        sheets.forEach((sheet, i) => assert.deepEqual(collisions(sheetSvg(sheet, i, sheets.length)), [], `${loc} ${JSON.stringify(params)} ${sheet.title}`));
      }
    } finally { locale = 'en'; }
  }
});

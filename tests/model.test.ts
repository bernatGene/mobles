import assert from 'node:assert/strict';
import { test } from 'node:test';
import Module, { type Manifold } from 'manifold-3d';
import { defaults, dimensions, makeParts, validate } from '../src/model';
import { makeCylinder, makeSolid } from '../src/solids';
import { makeJoinery, segments } from '../src/joinery';

const api = await Module();
api.setup();

test('all 34 wooden pieces have valid, non-overlapping assembled solids', () => {
  const parts = makeParts(defaults);
  assert.equal(parts.length, 34);
  assert.equal(new Set(parts.map(p => p.id)).size, parts.length);
  const solids: Manifold[] = [];
  try {
    for (const part of parts) {
      const local = makeSolid(api, part);
      assert.equal(local.status(), 'NoError', part.name);
      assert.ok(local.volume() > 0, part.name);
      const bbox = local.boundingBox();
      for (let axis = 0; axis < 3; axis++) {
        assert.ok(Math.abs(bbox.min[axis]) < 1e-5, `${part.name}: min axis ${axis}`);
        assert.ok(Math.abs(bbox.max[axis] - part.size[axis]) < 1e-5, `${part.name}: max axis ${axis}`);
      }
      solids.push(local.translate(part.origin));
      local.delete();
    }
    for (let a = 0; a < solids.length; a++) {
      for (let b = a + 1; b < solids.length; b++) {
        const intersection = solids[a].intersect(solids[b]);
        try {
          assert.equal(intersection.status(), 'NoError');
          assert.ok(intersection.volume() < 1e-5, `${parts[a].name} intersects ${parts[b].name}: ${intersection.volume()} mm³`);
        } finally { intersection.delete(); }
      }
    }
  } finally { solids.forEach(solid => solid.delete()); }
});

test('drawer bottoms fill the side rabbets end to end, under the back and sub-front', () => {
  const parts = makeParts(defaults);
  for (const bottom of parts.filter(p => p.category === 'bottoms')) {
    const id = bottom.id.replace(/-bottom$/, '');
    const side = parts.find(p => p.id === `${id}-side-0`)!;
    const back = parts.find(p => p.id === `${id}-back`)!;
    const subFront = parts.find(p => p.id === `${id}-sub-front`)!;
    const front = parts.find(p => p.id === `${id}-front`)!;
    assert.equal(bottom.origin[1], side.origin[1]);
    assert.equal(bottom.origin[2], side.origin[2] + side.cuts[0].min[2]);
    assert.equal(bottom.origin[0], side.origin[0]);
    assert.equal(bottom.size[0], side.size[0]);
    for (const wall of [back, subFront]) assert.equal(wall.origin[1], bottom.origin[1] + bottom.size[1]);
    assert.equal(subFront.origin[0] + subFront.size[0], front.origin[0]);
  }
});

test('fronts lip over the top and middle boards; doors close against the middle board', () => {
  const parts = makeParts(defaults);
  const { H, T1, T2, Lp, Dtol, Hl } = defaults;
  const d = dimensions(defaults);
  const board = (id: string) => parts.find(p => p.id === id)!;
  const middle = board('middle-board'), top = board('top-board');
  for (const front of parts.filter(p => p.category === 'fronts')) {
    assert.equal(front.size[1], d.drawerHeight);
    if (front.id.includes('lower')) assert.equal(middle.origin[1] + T1 - front.origin[1], Lp);
    else assert.equal(front.origin[1] + front.size[1], H - T1 - Dtol);
    assert.equal(front.origin[0], top.origin[0] + top.size[0]);
  }
  assert.equal(top.origin[1], H - T1 - T2);
  for (const door of parts.filter(p => p.category === 'doors')) {
    assert.equal(door.origin[1], Hl + Dtol);
    assert.ok(door.origin[1] < Hl + T1);
    const overlap = door.origin[1] + door.size[1] - middle.origin[1];
    assert.equal(overlap, T1 - Lp - Dtol);
    assert.equal(door.origin[0], middle.origin[0] + middle.size[0]);
  }
});

test('fronts retain specified gaps and drawer bodies retain rail clearances', () => {
  const parts = makeParts(defaults);
  const d = dimensions(defaults);
  const left = parts.find(p => p.id === 'drawer-left-upper-front')!;
  const right = parts.find(p => p.id === 'drawer-right-upper-front')!;
  const lower = parts.find(p => p.id === 'drawer-left-lower-front')!;
  assert.equal(right.origin[2] - left.origin[2] - d.Wdf, defaults.Dtol);
  assert.equal(left.origin[1] - lower.origin[1] - d.drawerHeight, defaults.Dtol);
  const door = parts.find(p => p.id === 'door-left')!;
  assert.equal(lower.origin[1] - door.origin[1] - door.size[1], defaults.Dtol);
  const upperBody = parts.find(p => p.id === 'drawer-left-upper-side-0')!;
  const lowerBody = parts.find(p => p.id === 'drawer-left-lower-side-0')!;
  assert.equal(upperBody.size[1], 72);
  assert.equal(upperBody.origin[1] - lowerBody.origin[1] - lowerBody.size[1], defaults.Dtol + 2 * defaults.Fo);
  assert.equal(lowerBody.origin[1] - (lower.origin[1] + defaults.Lp), defaults.T2 - defaults.Dtol - defaults.Lp + defaults.Cm);
  assert.equal(defaults.H - defaults.T1 - defaults.T2 - upperBody.origin[1] - upperBody.size[1], defaults.Cm);
  for (const column of ['left', 'right']) {
    const start = parts.find(p => p.id === `drawer-${column}-upper-side-0`)!;
    const bayStart = column === 'left' ? defaults.T1 : (defaults.L + defaults.T1) / 2;
    assert.ok(Math.abs(start.origin[2] - bayStart - defaults.Rc) < 1e-8);
  }
});

test('every part is machined from one face; only edge holes come from elsewhere', () => {
  for (const part of makeParts(defaults)) {
    const n = part.size.indexOf(Math.min(...part.size));
    const faces = new Set<string>();
    for (const hole of part.holes ?? []) if (hole.axis === n) faces.add(Math.abs(hole.at[n]) < 1e-8 ? 'A' : 'B');
    for (const cut of part.cuts.filter(c => c.groove)) faces.add(Math.abs(cut.min[n]) < 1e-8 ? 'A' : 'B');
    assert.ok(faces.size <= 1, `${part.name} is machined from both faces`);
  }
});

test('invalid dimensions are rejected before solid construction', () => {
  assert.ok(validate({ ...defaults, Hd: 2 }).length);
  assert.ok(validate({ ...defaults, Rz: 20 }).length);
  assert.ok(validate({ ...defaults, L: 70 }).length);
  assert.throws(() => makeParts({ ...defaults, T3: Number.NaN }));
});

test('a second parameter set still has usable rabbet and panel geometry', () => {
  const params = { ...defaults, H: 1100, L: 1200, D: 380, Hd: 120, T1: 25, T2: 18, Rc: 13 };
  assert.deepEqual(validate(params), []);
  for (const part of makeParts(params)) {
    const solid = makeSolid(api, part);
    try {
      assert.equal(solid.status(), 'NoError', part.name);
      assert.ok(solid.volume() > 0, part.name);
    } finally { solid.delete(); }
  }
});

test('every hole is drilled into material and blind holes leave at least 3 mm behind', () => {
  for (const part of makeParts(defaults).filter(p => p.holes)) {
    const blank = makeSolid(api, { ...part, holes: [] });
    try {
      for (const hole of part.holes!) {
        const end = hole.at[hole.axis] + hole.dir * hole.depth;
        const left = hole.dir > 0 ? part.size[hole.axis] - end : end;
        assert.ok(left > -1e-8 && (left < 1e-8 || left >= 3), `${part.name}: ${hole.label} leaves ${left} mm`);
        const drilled = makeSolid(api, { ...part, holes: [hole] });
        const removed = blank.volume() - drilled.volume();
        drilled.delete();
        const inner = hole.angle ? hole.diameter - 2 * hole.depth * Math.tan(hole.angle * Math.PI / 360) : hole.diameter;
        const nominal = Math.PI * hole.depth * (hole.diameter ** 2 + hole.diameter * inner + inner ** 2) / 12;
        assert.ok(removed > 0.95 * nominal, `${part.name}: ${hole.label} at ${hole.at} removes ${removed} of ${nominal} mm³`);
      }
    } finally { blank.delete(); }
  }
});

test('cams, cam bolts and dowels sit in their holes without cutting into wood', () => {
  const wood = makeParts(defaults).map(part => {
    const local = makeSolid(api, part);
    const placed = local.translate(part.origin);
    local.delete();
    return { part, placed };
  });
  try {
    for (const item of makeJoinery(defaults).items.filter(item => item.kind !== 'screw' && item.kind !== 'camNut')) {
      for (const { diameter, from, to } of segments(item)) {
        const [a, b] = [from * item.dir, to * item.dir].sort((x, y) => x - y);
        const segment = makeCylinder(api, item.at, item.axis, a, b, diameter);
        try {
          for (const { part, placed } of wood) {
            const overlap = segment.intersect(placed);
            const volume = overlap.volume();
            overlap.delete();
            assert.ok(volume < 1, `${item.kind} at ${item.at} cuts ${volume} mm³ into ${part.name}`);
          }
        } finally { segment.delete(); }
      }
    }
  } finally { wood.forEach(({ placed }) => placed.delete()); }
});

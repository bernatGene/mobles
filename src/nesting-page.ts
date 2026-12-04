import type { ManifoldToplevel } from 'manifold-3d';
import type { Part, V2, Vertex } from './model';
import { m } from './paraglide/messages.js';
import { nest, operations, place, stock, type Nesting, type Operation, type StockSheet } from './nesting';
import { zoomable } from './zoom';
import { createDxf } from './dxf';

const fmt = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 2, useGrouping: false }).replace('.', ',');
const percent = (fill: number) => fmt(Math.round(fill * 1000) / 10);
const xml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const TEXT = 32;

function annotations(sheet: StockSheet, index: number, total: number) {
  const used = new Set<Operation>(['cut']);
  const pocketDepths = new Set<string>();
  for (const p of sheet.placements) {
    p.flat.pocketDepths.forEach(d => { used.add('pocket'); pocketDepths.add(fmt(d)); });
    p.flat.holes.forEach(hole => used.add(hole.operation));
  }
  const [W, H] = sheet.size;
  const header = m.nesting_header({
    material: sheet.material, thickness: fmt(sheet.placements[0].flat.thickness), index: index + 1, total, width: fmt(W), height: fmt(H),
    count: sheet.placements.length, fill: percent(sheet.fill),
  });
  const names: Record<Operation, string> = {
    cut: m.op_cut(), pocket: m.op_pocket({ depth: [...pocketDepths].join(', ') }), through: m.op_through(),
    'blind-11.5': m.op_blind({ depth: '11,5' }), 'blind-21': m.op_blind({ depth: '21' }), countersink: m.op_countersink(), unknown: m.op_unknown(),
  };
  return { header, legend: (Object.keys(operations) as Operation[]).filter(o => used.has(o)).map(o => ({ operation: o, name: names[o] })) };
}

// All sheets in one drawing, in a grid 200 apart like the woodworker's example, each with its header and legend.
function nestingDxf(sheets: StockSheet[]) {
  const dxf = createDxf();
  const columns = 3, spacing = 200, cap = TEXT * 0.72;
  const rows = Array.from({ length: Math.ceil(sheets.length / columns) }, (_, r) => sheets.slice(r * columns, (r + 1) * columns));
  const heights = rows.map(row => Math.max(...row.map(s => s.size[1])));
  let top = heights.reduce((sum, h) => sum + h + spacing, -spacing);
  const extents: [number, number, number, number] = [0, 0, Math.max(...rows.map(row => row.reduce((sum, s) => sum + s.size[0] + spacing, -spacing))), top];
  rows.forEach((row, r) => {
    let left = 0;
    for (const sheet of row) {
      const [W, H] = sheet.size;
      const [ox, oy] = [left, top - heights[r]];
      const at = ([x, y]: V2): V2 => [ox + x, oy + y];
      const aci = (operation: Operation) => operations[operation].aci;
      dxf.polyline([[0, 0], [W, 0], [W, H], [0, H]].map(p => at(p as V2)), aci('cut'), true);
      for (const p of sheet.placements) {
        const moved = (loop: Vertex[]) => loop.map((v): Vertex => [...at(place(p, v)), v[2] ?? 0]);
        p.flat.pockets.forEach(loop => dxf.loop(moved(loop), aci('pocket')));
        p.flat.outline.forEach(loop => dxf.loop(moved(loop), aci('cut')));
        p.flat.holes.forEach(hole => dxf.circle(at(place(p, hole.at)), hole.diameter / 2, aci(hole.operation)));
        dxf.text(p.flat.label, at(place(p, p.flat.labelAt)), p.flat.labelSize * 0.72, 7, { middle: true, central: true, rotation: p.rotation });
      }
      const { header, legend } = annotations(sheet, sheets.indexOf(sheet), sheets.length);
      dxf.text(header, at([0, H + 30]), cap, 7);
      let x = 0;
      for (const { operation, name } of legend) {
        if (operation === 'pocket') dxf.polyline([[x, -70], [x + 60, -70], [x + 60, -70 + cap], [x, -70 + cap]].map(p => at(p as V2)), aci(operation), true);
        else dxf.line(at([x, -70 + TEXT / 3]), at([x + 60, -70 + TEXT / 3]), aci(operation));
        dxf.text(name, at([x + 80, -70]), cap, 7);
        x += 80 + name.length * TEXT * 0.56 + 70;
      }
      left += W + spacing;
    }
    top -= heights[r] + spacing;
  });
  return dxf.toBlob(extents);
}

function sheetSvg(sheet: StockSheet, index: number, total: number) {
  const [W, H] = sheet.size;
  const n = (v: number) => Number(v.toFixed(3));
  const xy = ([x, y]: V2) => `${n(x)} ${n(H - y)}`;
  // Sheet y points up; the SVG's points down, which turns counter-clockwise arcs into sweep flag 0.
  const path = (loop: Vertex[], at: (v: Vertex) => V2) => `M${xy(at(loop[0]))}` + loop.map((v, i) => {
    const [a, b] = [at(v), at(loop[(i + 1) % loop.length])];
    if (!v[2]) return `L${xy(b)}`;
    const angle = 4 * Math.atan(v[2]);
    const r = n(Math.hypot(b[0] - a[0], b[1] - a[1]) / (2 * Math.abs(Math.sin(angle / 2))));
    return `A${r} ${r} 0 ${Math.abs(angle) > Math.PI ? 1 : 0} ${v[2] > 0 ? 0 : 1} ${xy(b)}`;
  }).join('') + 'Z';
  const stroke = (operation: Operation) => `stroke="${operations[operation].color}"`;
  const shapes = sheet.placements.map(p => {
    const at = (v: Vertex) => place(p, v);
    const [cx, cy] = xy(at(p.flat.labelAt)).split(' ');
    return [
      ...p.flat.pockets.map(loop => `<path d="${path(loop, at)}" ${stroke('pocket')} fill="${operations.pocket.color}" fill-opacity="0.3"/>`),
      ...p.flat.outline.map(loop => `<path d="${path(loop, at)}" ${stroke('cut')}/>`),
      ...p.flat.holes.map(hole => { const [x, y] = at(hole.at); return `<circle cx="${n(x)}" cy="${n(H - y)}" r="${hole.diameter / 2}" ${stroke(hole.operation)}/>`; }),
      `<text x="${cx}" y="${cy}" font-size="${n(p.flat.labelSize)}" text-anchor="middle" dominant-baseline="central"${p.rotation ? ` transform="rotate(-90 ${cx} ${cy})"` : ''}>${xml(p.flat.label)}</text>`,
    ].join('');
  }).join('');
  const { header, legend: items } = annotations(sheet, index, total);
  let x = 0;
  const legend = items.map(({ operation: o, name }) => {
    const swatch = o === 'pocket'
      ? `<rect x="${x}" y="${H + 70 - TEXT * 0.7}" width="60" height="${TEXT * 0.7}" ${stroke(o)} fill="${operations.pocket.color}" fill-opacity="0.3"/>`
      : `<line x1="${x}" y1="${H + 70 - TEXT / 3}" x2="${x + 60}" y2="${H + 70 - TEXT / 3}" ${stroke(o)}/>`;
    const item = `${swatch}<text x="${x + 80}" y="${H + 70}" font-size="${TEXT}">${xml(name)}</text>`;
    x += 80 + name.length * TEXT * 0.56 + 70;
    return item;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -90 ${W + 120} ${H + 200}" font-family="Helvetica, Arial, sans-serif">
    <g fill="none"><rect x="0" y="0" width="${W}" height="${H}" ${stroke('cut')}/>${shapes}${legend}</g>
    <text x="0" y="-30" font-size="${TEXT}">${xml(header)}</text>
  </svg>`;
}

export function createNestingPage(container: HTMLElement, api: ManifoldToplevel, getParts: () => Part[]) {
  container.innerHTML = `
    <div class="drawing-toolbar"><h2>${m.nesting_title()}</h2><div class="drawing-actions"><button id="nesting-dxf">${m.download_dxf()}</button></div></div>
    <div class="drawing-workspace">
      <aside class="drawing-sidebar"><label class="drawing-select-label" for="nesting-select">${m.nesting_sheet()}</label><select id="nesting-select"></select>
        <h3>${m.nesting_parts()}</h3><ul id="nesting-members" class="nesting-list"></ul>
        <h3>${m.nesting_totals()}</h3><ul id="nesting-totals" class="nesting-list"></ul>
        <ul id="nesting-status" role="status"></ul>
      </aside>
      <div class="drawing-paper-area"><button id="nesting-prev" class="drawing-nav" aria-label="${m.previous_sheet()}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div id="nesting-sheet"></div><button id="nesting-next" class="drawing-nav" aria-label="${m.next_sheet()}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div>
    </div>`;
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
  const select = query<HTMLSelectElement>('#nesting-select');
  zoomable(query('#nesting-sheet'));
  const item = (html: string) => Object.assign(document.createElement('li'), { innerHTML: html });
  let nesting: Nesting | null = null;
  let active = 0;
  const update = () => {
    nesting = nest(api, getParts());
    const { sheets, warnings } = nesting;
    select.replaceChildren(...sheets.map((sheet, i) => Object.assign(document.createElement('option'), {
      value: String(i),
      textContent: m.nesting_option({ index: i + 1, total: sheets.length, material: sheet.material, thickness: fmt(sheet.placements[0].flat.thickness), count: sheet.placements.length }),
    })));
    query('#nesting-totals').replaceChildren(...(Object.keys(stock) as Part['material'][]).flatMap(material => {
      const used = sheets.filter(s => s.material === material);
      if (!used.length) return [];
      const fill = used.reduce((sum, s) => sum + s.fill, 0) / used.length;
      return [item(m.nesting_total_row({ material, thickness: fmt(used[0].placements[0].flat.thickness), sheets: used.length, width: fmt(stock[material][0]), height: fmt(stock[material][1]), fill: percent(fill) }))];
    }));
    query('#nesting-status').replaceChildren(...warnings.map(w => item(w)));
  };
  const render = () => {
    if (!nesting) update();
    const { sheets } = nesting!;
    active = Math.min(active, sheets.length - 1);
    const sheet = sheets[active];
    if (!sheet) return;
    select.value = String(active);
    query('#nesting-sheet').innerHTML = sheetSvg(sheet, active, sheets.length);
    const counts = new Map(sheet.placements.map(p => [p.flat, 0]));
    for (const p of sheet.placements) counts.set(p.flat, counts.get(p.flat)! + 1);
    query('#nesting-members').replaceChildren(...[...counts].map(([flat, count]) =>
      item(`<b>${flat.label}</b> × ${count} · ${flat.name} · ${fmt(flat.width)} × ${fmt(flat.height)}`)));
  };
  select.onchange = () => { active = Number(select.value); render(); };
  const step = (offset: number) => {
    const total = nesting?.sheets.length ?? 1;
    active = (active + offset + total) % total;
    render();
  };
  query('#nesting-dxf').onclick = () => {
    if (!nesting) update();
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(nestingDxf(nesting!.sheets)), download: 'consola-entrada-nesting.dxf' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  query('#nesting-prev').onclick = () => step(-1);
  query('#nesting-next').onclick = () => step(1);
  return {
    refresh() {
      nesting = null;
      if (!container.hidden) render();
    },
    show(partId: string | null) {
      if (!nesting) update();
      const found = nesting!.sheets.findIndex(s => s.placements.some(p => p.part.id === partId));
      if (found >= 0) active = found;
      render();
    },
  };
}

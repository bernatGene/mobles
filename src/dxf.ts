import type { V2, Vertex } from './model';

// An AutoCAD R14 drawing laid out like the woodworker's: everything on layer 0, meaning carried by the ACI colour,
// outlines as POLYLINE or LINE/ARC.
export function createDxf() {
  const body: string[] = [];
  let next = 0x100;
  const MODEL = '1F';
  const pair = (code: number, value: string | number) => `${String(code).padStart(3)}\r\n${code >= 60 && code < 100 ? String(value).padStart(6) : value}\r\n`;
  const n = (v: number) => String(Number(v.toFixed(6)));
  const entity = (type: string, color: number, subclass: string, owner = MODEL) => {
    const handle = (next++).toString(16).toUpperCase();
    body.push(pair(0, type) + pair(5, handle) + pair(330, owner) + pair(100, 'AcDbEntity') + pair(8, '0') + pair(62, color) + (subclass ? pair(100, subclass) : ''));
    return handle;
  };
  const xy = ([x, y]: V2, k = 0) => pair(10 + k, n(x)) + pair(20 + k, n(y)) + pair(30 + k, '0.0');
  const line = (a: V2, b: V2, color: number) => { entity('LINE', color, 'AcDbLine'); body.push(xy(a) + xy(b, 1)); };
  const polyline = (points: V2[], color: number, closed = false) => {
    if (points.length === 2) return line(points[0], points[1], color);
    const owner = entity('POLYLINE', color, 'AcDb2dPolyline');
    body.push(pair(66, 1) + xy([0, 0]) + (closed ? pair(70, 1) : ''));
    for (const p of points) { entity('VERTEX', color, 'AcDbVertex', owner); body.push(pair(100, 'AcDb2dVertex') + xy(p)); }
    entity('SEQEND', color, '', owner);
  };
  const circle = (c: V2, r: number, color: number) => { entity('CIRCLE', color, 'AcDbCircle'); body.push(xy(c) + pair(40, n(r))); };
  const loop = (vertices: Vertex[], color: number) => {
    if (!vertices.some(v => v[2])) return polyline(vertices.map(([x, y]) => [x, y]), color, true);
    vertices.forEach((v, i) => {
      const [a, b]: V2[] = [[v[0], v[1]], vertices[(i + 1) % vertices.length].slice(0, 2) as V2];
      if (!v[2]) return line(a, b, color);
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const chord = Math.hypot(dx, dy);
      const h = v[2] * chord / 2;
      const r = (chord * chord / 4 + h * h) / (2 * h);
      const centre: V2 = [(a[0] + b[0]) / 2 - dy / chord * (r - h), (a[1] + b[1]) / 2 + dx / chord * (r - h)];
      const angle = ([x, y]: V2) => Math.atan2(y - centre[1], x - centre[0]) * 180 / Math.PI;
      const [start, end] = v[2] > 0 ? [a, b] : [b, a];
      entity('ARC', color, 'AcDbCircle');
      body.push(xy(centre) + pair(40, n(Math.abs(r))) + pair(100, 'AcDbArc') + pair(50, n(angle(start))) + pair(51, n(angle(end))));
    });
  };
  // `at` is the text's left end (or middle) on the baseline (or cap middle); rotation 90 reads upwards. Height is the cap height.
  const text = (value: string, at: V2, height: number, color: number, { middle = false, central = false, rotation = 0 } = {}) => {
    entity('TEXT', color, 'AcDbText');
    const aligned = middle || central;
    body.push(xy(at) + pair(40, n(height)) + pair(1, value) + (rotation ? pair(50, n(rotation)) : '') + pair(7, 'STANDARD')
      + (aligned ? pair(72, middle ? 1 : 0) + xy(at, 1) : '') + pair(100, 'AcDbText') + (aligned ? pair(73, central ? 2 : 0) : ''));
  };

  const toString = ([x0, y0, x1, y1]: [number, number, number, number]) => {
    const table = (name: string, handle: string, entries: string[]) => pair(0, 'TABLE') + pair(2, name) + pair(5, handle) + pair(330, 0)
      + pair(100, 'AcDbSymbolTable') + pair(70, entries.length) + entries.join('') + pair(0, 'ENDTAB');
    const record = (type: string, handle: string, owner: string, subclass: string, fields: string) => pair(0, type) + pair(5, handle)
      + pair(330, owner) + pair(100, 'AcDbSymbolTableRecord') + pair(100, subclass) + fields;
    const ltype = (handle: string, name: string, description: string) => record('LTYPE', handle, '5', 'AcDbLinetypeTableRecord',
      pair(2, name) + pair(70, 0) + pair(3, description) + pair(72, 65) + pair(73, 0) + pair(40, '0.0'));
    const block = (name: string, handle: string, end: string, owner: string, paper: boolean) => pair(0, 'BLOCK') + pair(5, handle) + pair(330, owner)
      + pair(100, 'AcDbEntity') + (paper ? pair(67, 1) : '') + pair(8, '0') + pair(100, 'AcDbBlockBegin') + pair(2, name) + pair(70, 0) + xy([0, 0])
      + pair(3, name) + pair(1, '') + pair(0, 'ENDBLK') + pair(5, end) + pair(330, owner) + pair(100, 'AcDbEntity') + (paper ? pair(67, 1) : '')
      + pair(8, '0') + pair(100, 'AcDbBlockEnd');
    return [
      pair(0, 'SECTION') + pair(2, 'HEADER') + pair(9, '$ACADVER') + pair(1, 'AC1014') + pair(9, '$DWGCODEPAGE') + pair(3, 'ANSI_1252') + pair(9, '$HANDSEED') + pair(5, next.toString(16).toUpperCase())
        + pair(9, '$INSUNITS') + pair(70, 4) + pair(9, '$MEASUREMENT') + pair(70, 1) + pair(9, '$EXTMIN') + xy([x0, y0]) + pair(9, '$EXTMAX') + xy([x1, y1])
        + pair(0, 'ENDSEC'),
      pair(0, 'SECTION') + pair(2, 'CLASSES') + pair(0, 'ENDSEC'),
      pair(0, 'SECTION') + pair(2, 'TABLES')
        + table('VPORT', '8', [])
        + table('LTYPE', '5', [ltype('14', 'BYBLOCK', ''), ltype('15', 'BYLAYER', ''), ltype('16', 'CONTINUOUS', 'Solid line')])
        + table('LAYER', '2', [record('LAYER', '10', '2', 'AcDbLayerTableRecord', pair(2, '0') + pair(70, 0) + pair(62, 7) + pair(6, 'CONTINUOUS'))])
        + table('STYLE', '3', [record('STYLE', '11', '3', 'AcDbTextStyleTableRecord',
          pair(2, 'STANDARD') + pair(70, 0) + pair(40, '0.0') + pair(41, '1.0') + pair(50, '0.0') + pair(71, 0) + pair(42, '2.5') + pair(3, 'txt') + pair(4, ''))])
        + table('VIEW', '6', []) + table('UCS', '7', [])
        + table('APPID', '9', [record('APPID', '12', '9', 'AcDbRegAppTableRecord', pair(2, 'ACAD') + pair(70, 0))])
        + table('DIMSTYLE', 'A', [record('DIMSTYLE', '1D', 'A', 'AcDbDimStyleTableRecord', pair(2, 'STANDARD') + pair(70, 0))])
        + table('BLOCK_RECORD', '1', [
          record('BLOCK_RECORD', MODEL, '1', 'AcDbBlockTableRecord', pair(2, '*MODEL_SPACE')),
          record('BLOCK_RECORD', '1B', '1', 'AcDbBlockTableRecord', pair(2, '*PAPER_SPACE')),
        ])
        + pair(0, 'ENDSEC'),
      pair(0, 'SECTION') + pair(2, 'BLOCKS') + block('*MODEL_SPACE', '20', '21', MODEL, false) + block('*PAPER_SPACE', '1C', '1E', '1B', true) + pair(0, 'ENDSEC'),
      pair(0, 'SECTION') + pair(2, 'ENTITIES') + body.join('') + pair(0, 'ENDSEC'),
      pair(0, 'SECTION') + pair(2, 'OBJECTS')
        + pair(0, 'DICTIONARY') + pair(5, 'C') + pair(330, 0) + pair(100, 'AcDbDictionary') + pair(3, 'ACAD_GROUP') + pair(350, 'D')
        + pair(0, 'DICTIONARY') + pair(5, 'D') + pair(330, 'C') + pair(100, 'AcDbDictionary')
        + pair(0, 'ENDSEC'),
      pair(0, 'EOF'),
    ].join('');
  };
  // The drawing's code page is ANSI 1252, which matches Latin-1 for every character we write.
  const toBlob = (extents: [number, number, number, number]) =>
    new Blob([Uint8Array.from(toString(extents), c => c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63)], { type: 'application/dxf' });
  return { line, polyline, circle, loop, text, toString, toBlob };
}

import type { ManifoldToplevel } from 'manifold-3d';
import type { Brep, RhinoModule } from 'rhino3dm';
import { partBrep } from './brep';
import type { Params, Part } from './model';

const colors = { T1: [177, 140, 98], T2: [216, 187, 143], T3: [130, 155, 144] };

// Laid out like the reference model: one closed polysurface per piece, on a layer per board under "P".
// Millimetres, z up, the front facing -y.
export function create3dm(rhino: RhinoModule, api: ManifoldToplevel, parts: Part[], params: Params): Uint8Array {
  const file = new rhino.File3dm();
  file.applicationName = 'Consola entrada';
  file.settings().modelUnitSystem = rhino.UnitSystem.Millimeters;
  file.settings().modelAbsoluteTolerance = 0.001;
  const root = new rhino.Layer();
  root.name = 'P';
  file.layers().add(root);
  const layers = Object.fromEntries((Object.keys(colors) as Part['material'][]).map((material, i) => {
    const [r, g, b] = colors[material];
    const layer = new rhino.Layer();
    layer.name = `${material} ${params[material]} mm`;
    layer.color = { r, g, b, a: 255 };
    layer.parentLayerId = file.layers().get(0).id;
    file.layers().add(layer);
    return [material, i + 1];
  }));
  for (const part of parts) {
    const { bytes, meshes } = partBrep(api, part, p => [p[2] + part.origin[2], -p[0] - part.origin[0], p[1] + part.origin[1]]);
    let data = '';
    for (let i = 0; i < bytes.length; i += 0x8000) data += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    // What CommonObject.encode() gives for a Brep written by openNURBS 8 into a version 6 archive.
    const brep = rhino.CommonObject.decode({ version: 10000, archive3dm: 60, opennurbs: -1869833980, data: btoa(data) }) as Brep | null;
    if (!brep?.isValid) throw new Error(`${part.id}: invalid polysurface`);
    meshes.forEach(({ points, normals, triangles }, i) => {
      const mesh = new rhino.Mesh();
      mesh.vertices().setCount(points.length);
      points.forEach((p, k) => mesh.vertices().set(k, p));
      for (const normal of normals) mesh.normals().add(...normal);
      for (const triangle of triangles) mesh.faces().addTriFace(...triangle);
      // The typings have the arguments the other way round.
      (brep.faces().get(i).setMesh as unknown as (mesh: unknown, type: unknown) => boolean)(mesh, rhino.MeshType.Render);
    });
    const attributes = new rhino.ObjectAttributes();
    attributes.name = part.name;
    attributes.layerIndex = layers[part.material];
    file.objects().add(brep, attributes);
  }
  return file.toByteArray();
}

// The valley's ground: one mesh, six blended surfaces.
//
// Material weights travel as two vertex attributes (three weights each). The fragment
// shader samples every surface from the texture arrays in world space - so texture scale
// is in real metres and never stretches with the mesh - and cliffs use a triplanar
// projection so rock doesn't smear down vertical faces.
import * as THREE from 'three/webgpu';
import {
  attribute, texture, positionWorld, normalWorld, vec2, vec3, vec4, float, int,
  transformNormalToView, abs, pow, normalize, mx_noise_float,
} from 'three/tsl';
import { SPLAT } from './heightfield.js';
import { stylize, brush } from '../render/stylized.js';

export function buildTerrain(field, surfaces, scene) {
  const geo = new THREE.PlaneGeometry(field.size, field.size, field.segments, field.segments);
  geo.rotateX(-Math.PI / 2);   // row 0 now lies at z = -half, matching the heightfield grid

  const pos = geo.attributes.position;
  const count = pos.count;
  const splatA = new Float32Array(count * 3);
  const splatB = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    pos.setY(i, field.heights[i]);
    const s = i * SPLAT.length;
    splatA[i * 3] = field.splat[s];
    splatA[i * 3 + 1] = field.splat[s + 1];
    splatA[i * 3 + 2] = field.splat[s + 2];
    splatB[i * 3] = field.splat[s + 3];
    splatB[i * 3 + 1] = field.splat[s + 4];
    splatB[i * 3 + 2] = field.splat[s + 5];
  }
  geo.setAttribute('splatA', new THREE.BufferAttribute(splatA, 3));
  geo.setAttribute('splatB', new THREE.BufferAttribute(splatB, 3));
  geo.computeVertexNormals();

  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const wA = attribute('splatA', 'vec3');
  const wB = attribute('splatB', 'vec3');
  const weights = [wA.x, wA.y, wA.z, wB.x, wB.y, wB.z];
  const ROCK = SPLAT.indexOf('rock');

  const world = positionWorld;
  const nW = normalWorld;
  // Triplanar weights, sharpened so the blend zone between projections stays narrow.
  const tri = pow(abs(nW), vec3(4)).toVar();
  const triW = tri.div(tri.x.add(tri.y).add(tri.z));

  let albedo = vec3(0);
  let rough = float(0);
  let nrm = vec2(0);

  surfaces.layers.forEach((layer, i) => {
    const w = weights[i];
    const scale = float(1 / layer.tile);
    if (i === ROCK) {
      const top = texture(surfaces.albedo, world.xz.mul(scale)).depth(int(i));
      const sideX = texture(surfaces.albedo, world.zy.mul(scale)).depth(int(i));
      const sideZ = texture(surfaces.albedo, world.xy.mul(scale)).depth(int(i));
      const sample = top.mul(triW.y).add(sideX.mul(triW.x)).add(sideZ.mul(triW.z));
      albedo = albedo.add(sample.rgb.mul(w));
      rough = rough.add(sample.a.mul(w));
      const nTop = texture(surfaces.normal, world.xz.mul(scale)).depth(int(i)).xy;
      nrm = nrm.add(nTop.mul(2).sub(1).mul(w));
    } else {
      const uv = world.xz.mul(scale);
      const sample = texture(surfaces.albedo, uv).depth(int(i));
      albedo = albedo.add(sample.rgb.mul(w));
      rough = rough.add(sample.a.mul(w));
      nrm = nrm.add(texture(surfaces.normal, uv).depth(int(i)).xy.mul(2).sub(1).mul(w));
    }
  });

  // Low-frequency brightness variation breaks up any repeat the eye could still find.
  const macro = mx_noise_float(world.xz.mul(surfaces.cfg.macroScale)).mul(surfaces.cfg.macroStrength).add(1);
  material.colorNode = vec4(albedo.mul(macro).mul(brush(world, 'terrain', nW)), 1);
  stylize(material);
  material.roughnessNode = rough;

  // Tangent space for a top-down projection is fixed (+X, +Z), so the detail normal can be
  // added straight onto the geometric world normal.
  const detailed = normalize(nW.add(vec3(nrm.x, 0, nrm.y)));
  material.normalNode = transformNormalToView(detailed);

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);
  return mesh;
}

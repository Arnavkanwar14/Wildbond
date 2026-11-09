// The valley's ground: one mesh, six blended surfaces.
//
// Material weights travel as two vertex attributes (three weights each). The fragment
// shader samples every surface from the texture arrays in world space - so texture scale
// is in real metres and never stretches with the mesh - and cliffs use a triplanar
// projection so rock doesn't smear down vertical faces.
import * as THREE from 'three/webgpu';
import {
  attribute, texture, positionWorld, normalWorld, vec2, vec3, vec4, float, int,
  transformNormalToView, abs, pow, normalize, mx_noise_float, smoothstep, mix, color, length, uniform, cameraPosition, dot,
} from 'three/tsl';
import { SPLAT } from './heightfield.js';
import { stylize, brush, brushCells } from '../render/stylized.js';
import { wetness } from './weather.js';

/** 1 = edge wear and far colour on, 0 = off (checks A/B their cost: scripts/checks/terrain-look.mjs). */
export const terrainDetail = uniform(1);

/**
 * Per-vertex curvature in metres: the mean height of the ring `radius` vertices away minus the
 * vertex's own height. Negative on convex ground (riser lips, ridge tops), positive in hollows and
 * at the foot of a slope. One attribute, so the shader can wear edges with no extra reads.
 */
function curvature(field, radius) {
  const { verts, heights } = field;
  const out = new Float32Array(heights.length);
  const at = (c, r) => heights[Math.min(verts - 1, Math.max(0, r)) * verts + Math.min(verts - 1, Math.max(0, c))];
  for (let r = 0; r < verts; r += 1) {
    for (let c = 0; c < verts; c += 1) {
      let sum = 0;
      for (const [dc, dr] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius], [radius, radius], [-radius, -radius], [radius, -radius], [-radius, radius]]) sum += at(c + dc, r + dr);
      out[r * verts + c] = sum / 8 - heights[r * verts + c];
    }
  }
  return out;
}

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
  geo.setAttribute('curve', new THREE.BufferAttribute(curvature(field, surfaces.cfg.edges.radius), 1));
  geo.computeVertexNormals();

  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const wA = attribute('splatA', 'vec3');
  const wB = attribute('splatB', 'vec3');
  const weights = [wA.x, wA.y, wA.z, wB.x, wB.y, wB.z];
  const ROCK = SPLAT.indexOf('rock');
  const ROAD = SPLAT.indexOf('road');

  const world = positionWorld;
  const nW = normalWorld;
  // Triplanar weights, sharpened so the blend zone between projections stays narrow.
  const tri = pow(abs(nW), vec3(4)).toVar();
  const triW = tri.div(tri.x.add(tri.y).add(tri.z));

  let albedo = vec3(0);
  let rough = float(0);
  let nrm = vec3(0);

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
      // Detail normals projected like the albedo. Top-only normals on a cliff were sampled almost
      // constantly up the face and smeared the light into vertical 'wood grain'.
      const nTop = texture(surfaces.normal, world.xz.mul(scale)).depth(int(i)).xy.mul(2).sub(1);
      const nX = texture(surfaces.normal, world.zy.mul(scale)).depth(int(i)).xy.mul(2).sub(1);
      const nZ = texture(surfaces.normal, world.xy.mul(scale)).depth(int(i)).xy.mul(2).sub(1);
      const n3 = vec3(nTop.x, 0, nTop.y).mul(triW.y)
        .add(vec3(0, nX.y, nX.x).mul(triW.x))
        .add(vec3(nZ.x, nZ.y, 0).mul(triW.z));
      nrm = nrm.add(n3.mul(w));
    } else {
      const uv = world.xz.mul(scale);
      const sample = texture(surfaces.albedo, uv).depth(int(i));
      albedo = albedo.add(sample.rgb.mul(w));
      rough = rough.add(sample.a.mul(w));
      const n2 = texture(surfaces.normal, uv).depth(int(i)).xy.mul(2).sub(1);
      nrm = nrm.add(vec3(n2.x, 0, n2.y).mul(w));
    }
  });

  // Low-frequency brightness variation breaks up any repeat the eye could still find.
  const macroN = mx_noise_float(world.xz.mul(surfaces.cfg.macroScale));
  const macro = macroN.mul(surfaces.cfg.macroStrength).add(1);

  // Moss on flat rock ledges low in the valley, and snow on gentle high ground; the macro noise
  // breaks both edges so neither reads as a contour line. No extra texture reads.
  const M = surfaces.cfg.moss;
  const S = surfaces.cfg.snow;
  const rockW = weights[ROCK];
  const moss = rockW.mul(smoothstep(M.flat[0], M.flat[1], nW.y))
    .mul(float(1).sub(smoothstep(M.maxHeight - 4, M.maxHeight, world.y.add(macroN.mul(4)))))
    .mul(smoothstep(-0.2, 0.3, macroN)).mul(M.amount);
  const snow = smoothstep(S.height, S.height + S.fade, world.y.add(macroN.mul(S.noise)))
    .mul(smoothstep(S.flat[0], S.flat[1], nW.y));
  const ground0 = mix(mix(albedo.mul(macro), color(M.color).mul(macro), moss), color(S.color), snow);
  // The village square is cobbled: the baked brush's cells are the stones, their edges the
  // mortar. One texture read, and only where the square's packed-dirt road layer is painted.
  const C = surfaces.cfg.cobble;
  const plaza = (field.cfg.plazas || [])[0];
  let paved = ground0;
  if (plaza && C) {
    const toCentre = length(world.xz.sub(vec2(plaza.centre[0], plaza.centre[1])));
    const inSquare = float(1).sub(smoothstep(plaza.radius * C.inner, plaza.radius, toCentre)).mul(weights[ROAD]).mul(C.amount);
    const cells = brushCells(world.xz, C.scale);
    // cells is 0 at a cell's heart and 1 at its edge, so the joints are the HIGH values.
    const stone = float(1).sub(smoothstep(C.mortar[0], C.mortar[1], cells));   // 1 on a stone, 0 in a joint
    const cobble = color(C.color).mul(float(C.shadeLow).add(stone.mul(1 - C.shadeLow)))
      .mul(mx_noise_float(world.xz.mul(C.tintScale)).mul(C.tint).add(1));
    paved = mix(ground0, cobble, inSquare);
  }
  // Edge wear (NEXT-PLAN D3 leftovers, data/surfaces.json edges): convex edges - the lips of the
  // Cinder Steps risers, ridge tops, banks - catch a pale worn rim; the foot of a slope and hollows
  // darken. It is what makes a terrace read as a ledge and not a ramp.
  const E = surfaces.cfg.edges;
  const curve = attribute('curve', 'float');
  // Only beside rock: a lip is the top of a riser or cliff, not every meadow bump.
  const lip = smoothstep(E.lip[0], E.lip[1], float(0).sub(curve)).mul(smoothstep(E.nearRock[0], E.nearRock[1], weights[ROCK]))
    // and on the rounding itself, not the flat top of a dome (the shrine plateau went tan).
    .mul(float(1).sub(smoothstep(E.flatTop[0], E.flatTop[1], nW.y))).mul(terrainDetail);
  const foot = smoothstep(E.foot[0], E.foot[1], curve).mul(terrainDetail);
  const worn = mix(paved, color(E.lipColor).mul(macro), lip.mul(E.lipAmount)).mul(float(1).sub(foot.mul(E.footDark)));
  // Far colour (data/surfaces.json far): big warm/cool patches that grow with distance, so a long
  // view across the valley is not one even green. Near ground keeps its textures' own colour.
  const F = surfaces.cfg.far;
  const patch = mx_noise_float(world.xz.mul(F.scale)).add(mx_noise_float(world.xz.mul(F.scale * 3.1)).mul(0.5)).mul(0.67).mul(0.5).add(0.5);
  const hue = mix(color(F.cool), color(F.warm), smoothstep(0.25, 0.75, patch));
  // Normalised to unit brightness: the patches shift hue, never darken the view.
  const tint = hue.div(dot(hue, vec3(0.2126, 0.7152, 0.0722)));
  const away = smoothstep(F.near, F.far, length(world.sub(cameraPosition)));
  const farMix = float(F.base).add(away.mul(F.amount - F.base)).mul(terrainDetail);
  const ground = mix(worn, worn.mul(tint), farMix);
  // Rain darkens the ground and gives it a sheen (weather.js wetness).
  material.colorNode = vec4(ground.mul(brush(world, 'terrain', nW)).mul(float(1).sub(wetness.mul(0.3))), 1);
  stylize(material);
  material.roughnessNode = mix(rough, float(S.roughness), snow).mul(float(1).sub(wetness.mul(0.22)));

  // Tangent space for a top-down projection is fixed (+X, +Z), so the detail normal can be
  // added straight onto the geometric world normal.
  const detailed = normalize(nW.add(nrm));
  material.normalNode = transformNormalToView(detailed);

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);
  return mesh;
}

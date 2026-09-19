// Silverrun: a ribbon of water that follows the river's centre line and falls steadily
// downstream. Depth under each vertex is baked in, so the shader can shade shallows,
// deep channels and shoreline foam without reading the depth buffer.
import * as THREE from 'three/webgpu';
import {
  attribute, positionWorld, time, vec2, vec3, vec4, float, mix, smoothstep, normalize,
  mx_noise_float, transformNormalToView, color, uniform, viewportSharedTexture, screenUV, abs, pow, uv, texture,
} from 'three/tsl';
import { stylize, style } from '../render/stylized.js';
import cfg from '../../data/water.json';
import { polylineDistance } from './heightfield.js';

function resamplePolyline(points, spacing) {
  const out = [];
  let total = 0;
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    lengths.push(total);
  }
  const count = Math.max(2, Math.ceil(total / spacing));
  for (let s = 0; s <= count; s += 1) {
    const d = (s / count) * total;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < d) i += 1;
    const t = (d - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    out.push({
      x: points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
      z: points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t,
      along: d / total,
    });
  }
  return out;
}

/**
 * The waterfall at the river's source: a ribbon laid over the slope above the source (a cascade,
 * hugging the ground), from where the slope tops out down to the pool. Streaks scroll down it
 * fast; its edges fray into transparency.
 */
function buildWaterfall(field, samples, river, W, colors) {
  // samples[0] is the ribbon's extension into the slope; measure the fall from the real source.
  const s0 = samples[1];
  const s1 = samples[3];
  const len = Math.hypot(s0.x - s1.x, s0.z - s1.z) || 1;
  const dx = (s0.x - s1.x) / len;
  const dz = (s0.z - s1.z) / len;
  const base = field.riverSurfaceAt(0);
  const half = river.halfWidth * W.width;
  const positions = [];
  const uvs = [];
  const indices = [];
  const rows = W.rows;
  for (let i = 0; i <= rows; i += 1) {
    const t = i / rows;
    const m = W.from + (W.to - W.from) * t;   // metres out from the pool, up the slope
    const cx = s0.x + dx * m;
    const cz = s0.z + dz * m;
    for (const side of [-1, 1]) {
      const x = cx - dz * half * side;
      const z = cz + dx * half * side;
      const y = Math.max(base, field.heightAt(x, z)) + W.lift;
      positions.push(x, y, z);
      uvs.push(side * 0.5 + 0.5, t);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: 0.3, metalness: 0, side: THREE.DoubleSide });
  mat.depthWrite = false;
  const u = uv();
  const across = u.x.mul(W.streakScale);
  const down = u.y.mul(W.length).add(time.mul(W.speed));
  const streak = mx_noise_float(vec2(across, down.mul(0.25))).mul(0.6).add(mx_noise_float(vec2(across.mul(2.3), down.mul(0.6))).mul(0.4));
  const white = smoothstep(-0.1, 0.35, streak);
  mat.colorNode = vec4(mix(colors.shallow, colors.foam, white.mul(0.85).add(0.15)), 1);
  mat.emissiveNode = colors.foam.mul(white).mul(W.glow);
  const sides = smoothstep(0, 0.18, u.x).mul(smoothstep(1, 0.82, u.x));
  mat.opacityNode = sides.mul(smoothstep(-0.4, 0.2, streak)).mul(W.opacity);
  stylize(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'waterfall';
  mesh.renderOrder = 2;
  return mesh;
}

export function buildRiver(field, scene, fieldTex) {
  const river = field.cfg.river;
  const samples = resamplePolyline(river.points, cfg.sampleSpacing);
  const halfWidth = river.halfWidth + cfg.overhang;

  // Run the ribbon a little past the source into the slope, so its first edge is buried under
  // the waterfall's pool instead of ending in a cut across open grass.
  const [a0, a1] = [samples[0], samples[1]];
  const back = Math.hypot(a0.x - a1.x, a0.z - a1.z) || 1;
  samples.unshift({ x: a0.x + (a0.x - a1.x) / back * cfg.sourceExtend, z: a0.z + (a0.z - a1.z) / back * cfg.sourceExtend, along: 0 });
  let metres = -cfg.sourceExtend;

  const positions = [];
  const depths = [];
  const flows = [];
  const fromSource = [];
  const indices = [];

  samples.forEach((s, i) => {
    if (i > 0) metres += Math.hypot(s.x - samples[i - 1].x, s.z - samples[i - 1].z);
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    const surface = field.riverSurfaceAt(s.along);
    for (const sideSign of [-1, 1]) {
      const x = s.x - tz * halfWidth * sideSign;
      const z = s.z + tx * halfWidth * sideSign;
      positions.push(x, surface, z);
      depths.push(surface - field.heightAt(x, z));
      flows.push(tx, tz);
      fromSource.push(metres);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      // Counter-clockwise seen from above, so the surface faces up (the first version faced down and was culled).
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });

  // The centre line is where the bed is deepest; bake that in too, for the shallow edges.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('depth', new THREE.Float32BufferAttribute(depths, 1));
  geo.setAttribute('flow', new THREE.Float32BufferAttribute(flows, 2));
  geo.setAttribute('fromSource', new THREE.Float32BufferAttribute(fromSource, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Depth per pixel from the ground height texture: the ribbon has only two vertices across, both
  // on the banks, so a per-vertex depth was negative across the whole river.
  const groundUv = positionWorld.xz.add(fieldTex.half).div(fieldTex.size);
  const depth = positionWorld.y.sub(texture(fieldTex.height, groundUv).level(0).r);
  const flow = attribute('flow', 'vec2');
  const fromSrc = attribute('fromSource', 'float');
  const material = new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: cfg.roughness, metalness: 0 });
  material.depthWrite = false;
  material.envMapIntensity = cfg.envIntensity;

  const shallow = uniform(color(cfg.shallow));
  const deep = uniform(color(cfg.deep));
  const foam = uniform(color(cfg.foam));

  // Two noise layers scrolling downstream at different speeds give moving, non-repeating ripples.
  const p = positionWorld.xz.mul(cfg.rippleScale);
  const drift = flow.mul(time.mul(cfg.flowSpeed));
  const n1 = mx_noise_float(p.sub(drift));
  const n2 = mx_noise_float(p.mul(2.3).sub(drift.mul(1.7)).add(vec2(17.3, 4.1)));
  const ripple = n1.mul(0.65).add(n2.mul(0.35));
  const nx = mx_noise_float(p.add(vec2(0.07, 0)).sub(drift)).sub(n1);
  const nz = mx_noise_float(p.add(vec2(0, 0.07)).sub(drift)).sub(n1);
  const surfaceNormal = normalize(vec3(nx.mul(-cfg.rippleStrength * 14), 1, nz.mul(-cfg.rippleStrength * 14)));
  material.normalNode = transformNormalToView(surfaceNormal);

  const deepness = smoothstep(0, cfg.depthForDeep, depth);
  // Foam: a crisp band along the shallow edge, and a churned pool below the waterfall.
  const edge = float(1).sub(smoothstep(0, cfg.foamDepth, depth)).mul(smoothstep(0.1, 0.6, ripple.add(0.3)));
  const pool = float(1).sub(smoothstep(0, cfg.poolLength, fromSrc)).mul(smoothstep(-0.2, 0.3, ripple.add(n2.mul(0.5))));
  const foamMask = smoothstep(0.42, 0.55, edge.add(pool));

  // Refraction: the riverbed seen through the surface, bent by the ripple normal. The bed in the
  // screen copy is already lit, so it goes to emissive (unlit), fading to the deep colour.
  const bed = viewportSharedTexture(screenUV.add(surfaceNormal.xz.mul(cfg.refraction))).rgb;
  const clear = float(1).sub(deepness).mul(cfg.clarity);
  // Caustics: bright wandering lines on the shallows, from the two ripple layers already computed.
  // Clamped: |n1 - n2| reaches 2, and pow() of a negative base is NaN, which rendered as black blobs.
  const caustic = pow(float(1).sub(abs(n1.sub(n2))).clamp(0, 1), cfg.causticSharpness).mul(float(1).sub(deepness)).mul(cfg.caustics);
  const sunUp = smoothstep(0.0, 0.25, style.sunDir.y);
  material.colorNode = vec4(mix(mix(shallow.mul(float(1).sub(clear)), deep, deepness), foam, foamMask), 1);
  material.emissiveNode = bed.mul(shallow.mul(cfg.bedTint).add(float(1 - cfg.bedTint))).mul(clear).mul(float(1).sub(foamMask))
    .add(vec3(caustic.mul(sunUp)).mul(float(1).sub(foamMask)));
  // Only the very edge fades, to hide where the ribbon meets the bank.
  material.opacityNode = smoothstep(0, cfg.edgeFade, depth).max(foamMask);
  stylize(material);

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = 'river';
  mesh.renderOrder = 1;
  scene.add(mesh);
  void polylineDistance;
  const fall = buildWaterfall(field, samples, river, cfg.waterfall, { shallow, deep, foam });
  if (fall) scene.add(fall);
  return { mesh, fall, samples: samples.length };
}

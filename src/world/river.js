// Silverrun: a ribbon of water that follows the river's centre line and falls steadily
// downstream. Depth under each vertex is baked in, so the shader can shade shallows,
// deep channels and shoreline foam without reading the depth buffer.
import * as THREE from 'three/webgpu';
import {
  attribute, positionWorld, time, vec2, vec3, vec4, float, mix, smoothstep, normalize,
  mx_noise_float, transformNormalToView, color, uniform,
} from 'three/tsl';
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

export function buildRiver(field, scene) {
  const river = field.cfg.river;
  const samples = resamplePolyline(river.points, cfg.sampleSpacing);
  const halfWidth = river.halfWidth + cfg.overhang;

  const positions = [];
  const depths = [];
  const flows = [];
  const indices = [];

  samples.forEach((s, i) => {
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
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const depth = attribute('depth', 'float');
  const flow = attribute('flow', 'vec2');
  const material = new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: cfg.roughness, metalness: 0 });
  material.depthWrite = false;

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
  const shoreFoam = float(1).sub(smoothstep(0, cfg.foamDepth, depth)).mul(smoothstep(0.1, 0.6, ripple.add(0.3)));
  const base = mix(shallow, deep, deepness);
  material.colorNode = vec4(mix(base, foam, shoreFoam.mul(0.8)), 1);
  material.opacityNode = mix(float(cfg.opacityShore), float(0.94), smoothstep(0, 0.9, depth));

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = 'river';
  mesh.renderOrder = 1;
  scene.add(mesh);
  void polylineDistance;
  return { mesh, samples: samples.length };
}

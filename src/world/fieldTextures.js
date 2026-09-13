// The heightfield uploaded as GPU textures, so shaders can place things on the ground
// without the CPU touching each one: grass blades read their height and density here.
import * as THREE from 'three/webgpu';
import { SPLAT } from './heightfield.js';

/** True if (x, z) is inside a footprint rectangle grown by `margin` metres. */
function insideFootprint(x, z, fp, margin) {
  const dx = x - fp.x;
  const dz = z - fp.z;
  const c = Math.cos(-fp.yaw);
  const s = Math.sin(-fp.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= fp.hw + margin && Math.abs(lz) <= fp.hd + margin;
}

export function buildFieldTextures(field, footprints = []) {
  const n = field.verts;

  // Half floats, not full floats: WebGPU only allows linear filtering of float32 textures
  // behind an optional device feature, while float16 is always filterable. At these heights
  // half precision is about 3 cm, which is invisible under a blade of grass.
  const half16 = new Uint16Array(field.heights.length);
  for (let i = 0; i < field.heights.length; i += 1) half16[i] = THREE.DataUtils.toHalfFloat(field.heights[i]);
  const height = new THREE.DataTexture(half16, n, n, THREE.RedFormat, THREE.HalfFloatType);
  height.magFilter = THREE.LinearFilter;
  height.minFilter = THREE.LinearFilter;
  height.wrapS = height.wrapT = THREE.ClampToEdgeWrapping;
  height.generateMipmaps = false;
  height.needsUpdate = true;

  // R: how much grass grows here   G: meadow weight   B: forest weight   A: unused
  const g = new Uint8Array(n * n * 4);
  const ch = Object.fromEntries(SPLAT.map((name, i) => [name, i]));
  for (let i = 0; i < n * n; i += 1) {
    const s = i * SPLAT.length;
    const w = (name) => field.splat[s + ch[name]];
    const growth = w('grass') + w('meadow') * 1.1 + w('forest') * 0.55;
    const blocked = w('road') * 1.6 + w('sand') * 1.4 + w('rock') * 1.2 + field.riverMask[i] * 2;
    let density = Math.max(0, Math.min(1, growth - blocked));
    if (footprints.length && density > 0) {
      const x = -field.half + (i % n) * field.step;
      const z = -field.half + Math.floor(i / n) * field.step;
      if (footprints.some((fp) => insideFootprint(x, z, fp, 1.2))) density = 0;
    }
    g[i * 4] = Math.round(density * 255);
    g[i * 4 + 1] = Math.round(Math.min(1, w('meadow')) * 255);
    g[i * 4 + 2] = Math.round(Math.min(1, w('forest')) * 255);
    g[i * 4 + 3] = 255;
  }
  const growth = new THREE.DataTexture(g, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  growth.magFilter = THREE.LinearFilter;
  growth.minFilter = THREE.LinearFilter;
  growth.wrapS = growth.wrapT = THREE.ClampToEdgeWrapping;
  growth.generateMipmaps = false;
  growth.needsUpdate = true;

  return { height, growth, size: field.size, half: field.half };
}

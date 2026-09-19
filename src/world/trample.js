// Trample: a small R8 texture of where feet have pressed the grass down. It is world-anchored and
// wraps every `worldSize` metres, so nothing shifts as the player walks; a trail 64 m away would
// alias, but it has sprung back long before anyone gets there. The CPU stamps and decays it each
// frame (16k bytes) and the grass shader flattens blades by it, leaning them away from the press.
import * as THREE from 'three/webgpu';
import veg from '../../data/vegetation.json';

const cfg = veg.grass.trample;

export function createTrample() {
  const n = cfg.size;
  const texel = cfg.worldSize / n;
  const level = new Float32Array(n * n);
  const bytes = new Uint8Array(n * n);
  const texture = new THREE.DataTexture(bytes, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  let live = false;
  const wrap = (i) => ((i % n) + n) % n;

  return {
    texture,
    worldSize: cfg.worldSize,
    radius: cfg.radius,
    /** Presses a soft disc of `radius` metres at (x, z), rising toward 1 over ~1/rise seconds. */
    stamp(x, z, radius, dt) {
      const cx = x / texel;
      const cz = z / texel;
      const r = radius / texel + 1;
      for (let j = Math.floor(cz - r); j <= Math.ceil(cz + r); j += 1) {
        for (let i = Math.floor(cx - r); i <= Math.ceil(cx + r); i += 1) {
          const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / r;
          if (d >= 1) continue;
          const k = wrap(j) * n + wrap(i);
          level[k] = Math.min(1, level[k] + cfg.rise * dt * (1 - d * d));
          live = true;
        }
      }
    },
    /** Springs every blade back a little, then uploads the texture if anything is pressed. */
    update(dt) {
      if (!live) return;
      const fall = cfg.decay * dt;
      let any = false;
      for (let k = 0; k < level.length; k += 1) {
        if (level[k] <= 0) continue;
        level[k] = Math.max(0, level[k] - fall);
        bytes[k] = level[k] * 255;
        any = true;
      }
      live = any;
      texture.needsUpdate = true;
    },
  };
}

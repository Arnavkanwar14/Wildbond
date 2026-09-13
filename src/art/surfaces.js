// Ground surface textures, generated at load from periodic noise.
//
// Each layer gets an albedo+roughness texel (RGB + A) and a normal texel, packed into two
// DataArrayTextures - one array per map type rather than 12 separate textures, because a
// WebGPU shader stage has a hard limit on sampled textures and the terrain would hit it.
import * as THREE from 'three/webgpu';
import cfg from '../../data/surfaces.json';

// --- periodic value noise: tiles exactly, so a repeat never shows a seam -----------------
function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function periodicNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = x - xi;
  const v = y - yi;
  const su = u * u * (3 - 2 * u);
  const sv = v * v * (3 - 2 * v);
  const w = (a) => ((a % period) + period) % period;
  const a = hash(w(xi), w(yi), seed);
  const b = hash(w(xi + 1), w(yi), seed);
  const c = hash(w(xi), w(yi + 1), seed);
  const d = hash(w(xi + 1), w(yi + 1), seed);
  return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
}

function fbm(x, y, period, seed, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * periodicNoise(x * f, y * f, period * f, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Height functions per pattern, all in [0, 1] on a unit square that tiles. `g` is the grain
 * (noise cells across the tile) and `s` the stretch along one axis.
 */
const PATTERNS = {
  mottle: (u, v, g, s, seed) => fbm(u * g, v * g, g, seed, 5) * 0.75 + fbm(u * g * 4, v * g * 4, g * 4, seed + 11, 2) * 0.25,
  streak: (u, v, g, s, seed) => {
    const blades = fbm(u * g * s, v * g, g * s, seed, 4);
    return blades * 0.7 + fbm(u * g, v * g, g, seed + 5, 3) * 0.3;
  },
  litter: (u, v, g, s, seed) => {
    const soil = fbm(u * g, v * g, g, seed, 4);
    const leaves = smooth(0.58, 0.72, fbm(u * g * 3, v * g * 3, g * 3, seed + 3, 3));
    return soil * 0.55 + leaves * 0.45;
  },
  strata: (u, v, g, s, seed) => {
    const warp = fbm(u * g, v * g, g, seed + 7, 3) * 2.2;
    const bands = Math.abs(Math.sin((v * s + warp * 0.35) * Math.PI * 2));
    const crack = 1 - Math.pow(Math.abs(fbm(u * g * 2, v * g * 2, g * 2, seed, 4) * 2 - 1), 0.5);
    return bands * 0.22 + fbm(u * g * 2, v * g * 2, g * 2, seed + 1, 5) * 0.6 + crack * 0.18;
  },
  ripple: (u, v, g, s, seed) => {
    const warp = fbm(u * 3, v * 3, 3, seed, 3) * 1.6;
    const wave = Math.sin((u * g + warp) * Math.PI * 2) * 0.5 + 0.5;
    return wave * 0.35 + fbm(u * g * 3, v * g * 3, g * 3, seed + 2, 3) * 0.65;
  },
  pebble: (u, v, g, s, seed) => {
    const base = fbm(u * g, v * g, g, seed, 4);
    const stones = smooth(0.62, 0.7, fbm(u * g * 2.5, v * g * 2.5, g * 2.5, seed + 9, 2));
    return base * 0.6 + stones * 0.4;
  },
};

function buildLayer(layer, index, size, albedo, normals) {
  const pattern = PATTERNS[layer.pattern];
  const g = layer.grain;
  const s = layer.stretch || 1;
  const seed = 700 + index * 131;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) height[y * size + x] = pattern(x / size, y / size, g, s, seed);
  }

  const dark = new THREE.Color(layer.dark);
  const base = new THREE.Color(layer.base);
  const accent = new THREE.Color(layer.accent);
  const c = new THREE.Color();
  const [rMin, rMax] = layer.roughness;
  const offset = index * size * size * 4;
  const strength = layer.normal * cfg.normalStrength * size * 0.012;
  const at = (x, y) => height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const h = height[y * size + x];
      c.copy(dark).lerp(base, smooth(0.15, 0.55, h)).lerp(accent, smooth(0.55, 0.95, h));
      const i = offset + (y * size + x) * 4;
      albedo[i] = Math.round(clamp01(c.r) * 255);
      albedo[i + 1] = Math.round(clamp01(c.g) * 255);
      albedo[i + 2] = Math.round(clamp01(c.b) * 255);
      // Raised detail is smoother; crevices are rough. Stored linear in alpha.
      albedo[i + 3] = Math.round((rMax + (rMin - rMax) * h) * 255);

      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      normals[i] = Math.round((-dx / len * 0.5 + 0.5) * 255);
      normals[i + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255);
      normals[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
      normals[i + 3] = 255;
    }
  }
}

function arrayTexture(data, size, layers, colorSpace) {
  const tex = new THREE.DataArrayTexture(data, size, size, layers);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = cfg.anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** @returns {{albedo: THREE.DataArrayTexture, normal: THREE.DataArrayTexture, layers: object[], ms: number}} */
export function buildSurfaces() {
  const started = performance.now();
  const size = cfg.size;
  const count = cfg.layers.length;
  const albedo = new Uint8Array(size * size * 4 * count);
  const normals = new Uint8Array(size * size * 4 * count);
  cfg.layers.forEach((layer, i) => buildLayer(layer, i, size, albedo, normals));
  return {
    albedo: arrayTexture(albedo, size, count, THREE.SRGBColorSpace),
    normal: arrayTexture(normals, size, count, THREE.NoColorSpace),
    layers: cfg.layers,
    cfg,
    ms: Math.round(performance.now() - started),
  };
}

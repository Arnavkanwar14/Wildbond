// Seeded 2D simplex noise with fractal helpers. The terrain, scatter placement and grass
// density all sample this, so one seed reproduces the whole valley exactly.

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = [
  [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1],
];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createNoise(seed) {
  const random = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) p[i] = i;
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];

  /** Simplex noise in [-1, 1]. */
  function simplex(x, y) {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;

    let n = 0;
    let c = 0.5 - x0 * x0 - y0 * y0;
    if (c > 0) { const g = GRAD[perm[ii + perm[jj]] & 7]; c *= c; n += c * c * (g[0] * x0 + g[1] * y0); }
    c = 0.5 - x1 * x1 - y1 * y1;
    if (c > 0) { const g = GRAD[perm[ii + i1 + perm[jj + j1]] & 7]; c *= c; n += c * c * (g[0] * x1 + g[1] * y1); }
    c = 0.5 - x2 * x2 - y2 * y2;
    if (c > 0) { const g = GRAD[perm[ii + 1 + perm[jj + 1]] & 7]; c *= c; n += c * c * (g[0] * x2 + g[1] * y2); }
    return 70 * n;
  }

  /** Fractal sum, normalised back to roughly [-1, 1]. */
  function fbm(x, y, octaves = 5, lacunarity = 2, gain = 0.5) {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o += 1) {
      sum += amp * simplex(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  /** Ridged fractal in [0, 1]: sharp crests, which is what cliffs and ridgelines want. */
  function ridged(x, y, octaves = 5, lacunarity = 2.1, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let prev = 1;
    for (let o = 0; o < octaves; o += 1) {
      let n = 1 - Math.abs(simplex(x * freq, y * freq));
      n *= n;
      sum += n * amp * prev;
      prev = n;
      amp *= gain;
      freq *= lacunarity;
    }
    return Math.min(1, sum);
  }

  return { simplex, fbm, ridged, random };
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const lerp = (a, b, t) => a + (b - a) * t;

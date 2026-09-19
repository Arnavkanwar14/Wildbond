// Procedural boulders: a low-poly sphere cut by a handful of random planes, which leaves the
// broad flat facets a stylized rock reads by, then squashed, given a flat buried base, and
// coloured per facet - lighter on top faces, with a moss tint on the flattest ones so rocks sit in
// the same world as the terrain's mossy ledges. Flat-shaded on purpose: under the cel ramp each
// facet takes one tone.
import * as THREE from 'three/webgpu';
import { mulberry32 } from '../world/noise.js';

const range = (r, [a, b]) => a + r() * (b - a);

export function buildRock(seed, cfg) {
  const r = mulberry32(seed);
  const size = range(r, cfg.size);
  let geo = new THREE.IcosahedronGeometry(1, cfg.detail);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const pos = geo.attributes.position;
  const p = new THREE.Vector3();

  // Plane cuts: every vertex beyond a plane is pushed back onto it.
  const planes = Array.from({ length: Math.round(range(r, cfg.cuts)) }, () => {
    const n = new THREE.Vector3(r() * 2 - 1, r() * 1.4 - 0.4, r() * 2 - 1).normalize();
    return { n, o: range(r, cfg.cutDepth) };
  });
  const stretch = new THREE.Vector3(range(r, cfg.stretch[0]), range(r, cfg.stretch[1]), range(r, cfg.stretch[2]));
  for (let i = 0; i < pos.count; i += 1) {
    p.fromBufferAttribute(pos, i);
    for (const { n, o } of planes) {
      const d = p.dot(n) - o;
      if (d > 0) p.addScaledVector(n, -d);
    }
    p.multiply(stretch);
    p.y = Math.max(p.y, -cfg.base * stretch.y);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeBoundingBox();
  geo.translate(0, -geo.boundingBox.min.y - cfg.bury * stretch.y, 0);
  geo.scale(size, size, size);
  geo.computeVertexNormals();   // non-indexed: one normal per face = flat facets

  // Per-face colour: base rock, a little hue drift, lighter facing up, moss on the flattest tops.
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const base = new THREE.Color(cfg.colors[Math.floor(r() * cfg.colors.length)]);
  const moss = new THREE.Color(cfg.moss);
  const c = new THREE.Color();
  for (let f = 0; f < pos.count; f += 3) {
    const up = nrm.getY(f);
    c.copy(base).multiplyScalar(0.78 + 0.22 * (up * 0.5 + 0.5) + (r() - 0.5) * 0.12);
    // Moss on every facet facing up past mossUp, fading in, so a rock gets one mossy cap.
    if (up > cfg.mossUp) c.lerp(moss, Math.min(1, (up - cfg.mossUp) / (1 - cfg.mossUp) * 1.6) * cfg.mossAmount);
    for (let k = 0; k < 3; k += 1) colors.set([c.r, c.g, c.b], (f + k) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const radius = Math.max(stretch.x, stretch.z) * size * 0.8;
  return { bark: geo, leaves: null, cards: null, height: stretch.y * size * 2, collider: radius };
}

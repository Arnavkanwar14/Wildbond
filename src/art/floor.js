// Forest-floor dressing (NEXT-PLAN Stage 2 item 3, the D2 leftovers): ferns, fallen logs and
// mushroom clusters. They are forest VARIANTS like the rocks, so they ride the forest's
// hand-rolled instancing, chunk culling and colliders, and draw with the bark material (vertex
// colour x baked brush, stylized light): no new shader. Every number comes from the variant's
// block in data/vegetation.json.
//
// Shapes sit with their base at local y = `lift`, because every forest placement is sunk 0.25 m
// (forest.js) so trunks never float; the lift brings small things back up to the ground.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../world/noise.js';

const range = (r, [a, b]) => a + r() * (b - a);
const pick = (r, list) => list[Math.floor(r() * list.length)];

/**
 * A fern: fronds arching out of a crown, each a spine with alternating leaflet triangles, so the
 * silhouette reads as a frond and not a ribbon. Both faces are emitted (the bark material is
 * single-sided) and every normal leans toward straight up, so a fern lights like the grass
 * around it instead of flickering frond by frond.
 */
export function buildFern(seed, cfg) {
  const r = mulberry32(seed);
  const pos = [];
  const nrm = [];
  const col = [];
  const base = new THREE.Color(pick(r, cfg.colors));
  const tip = new THREE.Color(cfg.tip);
  const c = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  const tri = (a, b, d, ca, cb, cd) => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    for (const [face, sign] of [[[a, b, d], 1], [[a, d, b], -1]]) {
      const fn = n.clone().multiplyScalar(sign).lerp(up, cfg.normalUp).normalize();
      for (const p of face) { pos.push(p.x, p.y, p.z); nrm.push(fn.x, fn.y, fn.z); }
      for (const cc of sign > 0 ? [ca, cb, cd] : [ca, cd, cb]) col.push(cc.r, cc.g, cc.b);
    }
  };
  const fronds = Math.round(range(r, cfg.fronds));
  const segs = cfg.segments;
  const size = range(r, cfg.size);
  for (let f = 0; f < fronds; f += 1) {
    const yaw = (f / fronds) * Math.PI * 2 + (r() - 0.5) * 0.7;
    const dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const length = size * range(r, [0.75, 1.1]);
    const rise = range(r, cfg.rise);
    // The spine: starts steep, droops as it goes (angle falls linearly along the frond).
    const spine = [new THREE.Vector3(0, cfg.lift, 0)];
    for (let i = 1; i <= segs; i += 1) {
      const t = i / segs;
      const angle = rise - cfg.droop * t;
      const step = length / segs;
      spine.push(spine[i - 1].clone()
        .addScaledVector(dir, Math.cos(angle) * step)
        .add(new THREE.Vector3(0, Math.sin(angle) * step, 0)));
    }
    for (let i = 0; i < segs; i += 1) {
      const t = (i + 0.5) / segs;
      const w = length * cfg.width * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t)), 0.8);
      const a = spine[i];
      const b = spine[i + 1];
      const mid = a.clone().lerp(b, 0.5);
      const fwd = b.clone().sub(a).normalize();
      c.copy(base).lerp(tip, t * cfg.tipMix).multiplyScalar(0.8 + 0.2 * t);
      const shade = c.clone().multiplyScalar(0.8);
      for (const s of [-1, 1]) {
        // Leaflet tip: out to the side, forward along the frond, and a little up (a shallow V).
        const tipP = mid.clone().addScaledVector(side, s * w).addScaledVector(fwd, w * cfg.sweep).add(new THREE.Vector3(0, w * cfg.cup, 0));
        tri(a, b, tipP, shade, shade, c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return { bark: geo, leaves: null, cards: null, height: size };
}

/** Colours each vertex of an indexed geometry with fn(position, normal) -> Color. */
function paint(geo, fn) {
  geo.deleteAttribute('uv');
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const out = new Float32Array(p.count * 3);
  const pv = new THREE.Vector3();
  const nv = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 1) {
    const cc = fn(pv.fromBufferAttribute(p, i), nv.fromBufferAttribute(n, i));
    out[i * 3] = cc.r; out[i * 3 + 1] = cc.g; out[i * 3 + 2] = cc.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geo;
}

/**
 * A fallen log along local X: a lumpy, slightly tapered cylinder with pale cut ends, darker bark
 * furrows, a moss blanket on top and a broken branch stub or two. Returns `box` (half sizes and
 * centre height, local) so forest.js gives it a rotated box collider instead of a post.
 */
export function buildLog(seed, cfg) {
  const r = mulberry32(seed);
  const length = range(r, cfg.length);
  const radius = range(r, cfg.radius);
  const bark = new THREE.Color(pick(r, cfg.bark));
  const moss = new THREE.Color(cfg.moss);
  const wood = new THREE.Color(cfg.endWood);
  const k = r() * 10;
  const body = new THREE.CylinderGeometry(radius * cfg.taper, radius, length, 12, 8, false);
  // Lumps and furrows as a function of angle and length, so the welded seam stays closed.
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ang = Math.atan2(z, x);
    const s = 1 + cfg.lumps * (Math.sin(ang * 3 + k) * 0.6 + Math.sin(y * 1.7 + k) * 0.4);
    p.setXYZ(i, x * s, y, z * s);
  }
  body.computeVertexNormals();
  body.rotateZ(Math.PI / 2);          // lie along X
  const centreY = radius * cfg.rest + cfg.lift;
  body.translate(0, centreY, 0);
  const c = new THREE.Color();
  paint(body, (pv, nv) => {
    if (Math.abs(nv.x) > 0.85 && Math.abs(pv.x) > length / 2 - 0.02) {
      // Cut end: pale wood, darker rings.
      const rr = Math.hypot(pv.y - centreY, pv.z) / radius;
      return c.copy(wood).multiplyScalar(0.8 + 0.2 * Math.cos(rr * cfg.rings * Math.PI));
    }
    const ang = Math.atan2(pv.z, pv.y - centreY);
    const furrow = 0.82 + 0.18 * Math.abs(Math.sin(ang * cfg.furrows + pv.x * 0.6));
    c.copy(bark).multiplyScalar(furrow * (0.75 + 0.25 * Math.max(0, nv.y)));
    if (nv.y > cfg.mossUp) c.lerp(moss, Math.min(1, (nv.y - cfg.mossUp) / (1 - cfg.mossUp) * 1.8) * cfg.mossAmount);
    return c;
  });
  const parts = [body];
  const stubs = Math.round(range(r, cfg.stubs));
  for (let i = 0; i < stubs; i += 1) {
    const sr = radius * range(r, [0.25, 0.4]);
    const sl = radius * range(r, [0.9, 1.6]);
    const stub = new THREE.CylinderGeometry(sr * 0.6, sr, sl, 6, 1, false);
    stub.translate(0, sl / 2 + radius * 0.6, 0);
    stub.rotateX(range(r, [-0.9, 0.9]));
    stub.translate(range(r, [-0.35, 0.35]) * length, centreY, 0);
    stub.computeVertexNormals();
    parts.push(paint(stub, (pv, nv) => c.copy(bark).multiplyScalar(0.7 + 0.25 * Math.max(0, nv.y))));
  }
  return {
    bark: mergeGeometries(parts), leaves: null, cards: null, height: radius * 2,
    box: { hx: length / 2, hy: radius * 0.9, hz: radius * 0.9, cy: centreY },
  };
}

/**
 * A mushroom cluster: two to five stems with domed caps, the caps one colour per cluster with a
 * pale rim and dark gills underneath, leaning a little away from the cluster's middle.
 */
export function buildMushrooms(seed, cfg) {
  const r = mulberry32(seed);
  const capColor = new THREE.Color(pick(r, cfg.caps));
  const stemColor = new THREE.Color(cfg.stem);
  const gill = new THREE.Color(cfg.gill);
  const rim = new THREE.Color(cfg.rim);
  const c = new THREE.Color();
  const parts = [];
  const count = Math.round(range(r, cfg.count));
  for (let i = 0; i < count; i += 1) {
    const s = range(r, cfg.size) * (i === 0 ? 1 : range(r, [0.55, 0.9]));
    const a = r() * Math.PI * 2;
    const off = i === 0 ? 0 : range(r, [0.06, 0.16]);
    const h = s * range(r, [1.1, 1.7]);
    const lean = new THREE.Euler(Math.sin(a) * 0.25 * (off > 0), 0, -Math.cos(a) * 0.25 * (off > 0));
    const place = (g) => {
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(lean));
      g.translate(Math.cos(a) * off, cfg.lift, Math.sin(a) * off);
      return g;
    };
    const stem = new THREE.CylinderGeometry(s * 0.17, s * 0.24, h, 6, 1, true);
    stem.translate(0, h / 2, 0);
    stem.computeVertexNormals();
    parts.push(place(paint(stem, (pv) => c.copy(stemColor).multiplyScalar(0.75 + 0.25 * Math.min(1, pv.y / h)))));
    const cap = new THREE.SphereGeometry(s * 0.5, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.58);
    cap.scale(1, cfg.capSquash, 1);
    cap.translate(0, h - s * 0.12, 0);
    cap.computeVertexNormals();
    const topY = h - s * 0.12;
    parts.push(place(paint(cap, (pv, nv) => {
      if (nv.y < 0.1) return c.copy(gill);
      const edge = 1 - Math.min(1, (pv.y - topY) / (s * 0.5 * cfg.capSquash));
      return c.copy(capColor).lerp(rim, Math.max(0, edge - 0.55) * 1.6).multiplyScalar(0.85 + 0.15 * nv.y);
    })));
    // Underside disc so the cap is not hollow from below.
    const under = new THREE.CircleGeometry(s * 0.5 * Math.sin(Math.PI * 0.58), 10);
    under.rotateX(Math.PI / 2);
    under.translate(0, topY + s * 0.5 * cfg.capSquash * Math.cos(Math.PI * 0.58), 0);
    under.computeVertexNormals();
    parts.push(place(paint(under, () => c.copy(gill))));
  }
  return { bark: mergeGeometries(parts), leaves: null, cards: null, height: 0.3 };
}

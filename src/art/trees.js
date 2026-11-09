// Procedural trees: oak, pine and birch. Each builder returns two geometries - bark and
// canopy - with vertex colours for self-shading. Built once per shape, then instanced.
//
// Foliage gets "spherical" normals: each leaf-clump vertex's normal points away from its
// clump's centre. Light then wraps a canopy as one soft volume, the way a real crown reads
// from a distance, instead of revealing every triangle. Vertices are welded first so nothing
// renders faceted.
import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../world/noise.js';
import veg from '../../data/vegetation.json';
import { buildRock } from './rocks.js';
import { buildFern, buildLog, buildMushrooms } from './floor.js';
import { tube } from './tube.js';

/** How far leaf normals bend toward a clump's centre (data/vegetation.json, trees.canopyRound). */
const ROUND = veg.trees.canopyRound;
const CARDS = veg.trees.cards;
const TRUNK = veg.trees.trunks;

const range = (r, [a, b]) => a + r() * (b - a);

/** Weld, colour and give an indexed geometry smooth normals. */
function finish(geo, color, shade) {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('along');
  const welded = mergeVertices(geo, 1e-4);
  const pos = welded.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    c.copy(color).multiplyScalar(shade ? shade(pos.getX(i), pos.getY(i), pos.getZ(i)) : 1);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  welded.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  welded.computeVertexNormals();
  return welded;
}

/** Blends each normal toward the direction from `centre`, for soft volumetric foliage. */
function sphericalNormals(geo, centre, amount) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const s = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nrm, i);
    s.copy(p).sub(centre).normalize();
    n.lerp(s, amount).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  nrm.needsUpdate = true;
  return geo;
}

function lumpy(geo, r, amount) {
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  // Displace by a smooth function of direction, not per vertex, so welded seams stay closed.
  const k1 = r() * 10;
  const k2 = r() * 10;
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    const d = v.clone().normalize();
    const wobble = Math.sin(d.x * 3.1 + k1) * Math.cos(d.z * 2.7 + k2) + Math.sin(d.y * 4.3 + k1 * 0.5) * 0.5;
    v.multiplyScalar(1 + wobble * amount * 0.5);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

/**
 * A trunk as a smooth tube (src/art/tube.js) up a gently wandering centre line: a flared base,
 * a lean that grows toward the top, and a few root buttresses spreading into the ground. Bark
 * shading darkens at the foot and runs in vertical furrows. Numbers in data/vegetation.json
 * trees.trunks.
 */
function trunk(r, height, radius, lean, barkColor) {
  const points = [];
  const n = TRUNK.points;
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const wander = i === 0 ? 0 : TRUNK.wander * radius * 2;
    points.push(new THREE.Vector3(
      lean.x * t * t * height * 0.12 + (r() - 0.5) * wander,
      t * height,
      lean.z * t * t * height * 0.12 + (r() - 0.5) * wander,
    ));
  }
  const profile = (t) => radius * (1 - t * (1 - TRUNK.topShare)) * (1 + Math.pow(1 - Math.min(1, t * 7), 2) * TRUNK.flare);
  const parts = [tube(points, profile, { radial: TRUNK.radial, samples: n * 2, capStart: false, capEnd: true })];
  const roots = Math.round(range(r, TRUNK.roots));
  for (let i = 0; i < roots; i += 1) {
    const a = (i / roots) * Math.PI * 2 + r() * 0.6;
    const reach = radius * range(r, TRUNK.rootReach);
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    parts.push(tube([
      new THREE.Vector3(0, radius * 1.6, 0).addScaledVector(out, radius * 0.4),
      new THREE.Vector3(0, radius * 0.5, 0).addScaledVector(out, reach * 0.55),
      new THREE.Vector3(0, -radius * 0.6, 0).addScaledVector(out, reach),
    ], [radius * 0.55, radius * 0.38, radius * 0.12], { radial: 5, samples: 3, capStart: false, capEnd: false }));
  }
  const geo = mergeGeometries(parts.map((p) => { p.deleteAttribute('along'); return p; }));
  return finish(geo, barkColor, (x, y, z) => (0.5 + 0.5 * Math.min(1, Math.max(0, y) / (height * 0.35)))
    * (1 - TRUNK.furrow + TRUNK.furrow * Math.abs(Math.sin(Math.atan2(z, x) * TRUNK.furrows + y * 0.7))));
}

/** A branch: a tapering tube from the trunk that arches up toward its clump. */
function branch(from, to, radius, barkColor) {
  const mid = from.clone().lerp(to, 0.5);
  mid.y += from.distanceTo(to) * TRUNK.branchArch;
  const geo = tube([from, mid, to], [radius, radius * 0.7, radius * 0.35], { radial: 5, samples: 4, capStart: false, capEnd: true });
  return finish(geo, barkColor, () => 0.75);
}

function clump(r, centre, radius, squash, colorHex, detail) {
  const geo = lumpy(new THREE.IcosahedronGeometry(radius, detail), r, 0.32);
  geo.scale(1, squash, 1);
  geo.translate(centre.x, centre.y, centre.z);
  const shade = (x, y, z) => {
    const up = (y - centre.y) / radius;
    const out = Math.hypot(x - centre.x, z - centre.z) / radius;
    return 0.5 + 0.32 * THREE.MathUtils.clamp(up * 0.5 + 0.5, 0, 1) + 0.22 * Math.min(1, out);
  };
  return withCentre(sphericalNormals(finish(geo, new THREE.Color(colorHex), shade), centre, ROUND), centre, 1 / CARDS.shell - 1);
}

/**
 * Tags every vertex with its clump's centre and how much it may grow (forest.js far crowns: as a
 * tree's leaf cards fade with distance, the solid clump under them swells back to full size).
 */
export function withCentre(geo, centre, grow) {
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) { c[i * 3] = centre.x; c[i * 3 + 1] = centre.y; c[i * 3 + 2] = centre.z; }
  geo.setAttribute('centre', new THREE.BufferAttribute(c, 3));
  geo.setAttribute('grow', new THREE.BufferAttribute(new Float32Array(n).fill(grow), 1));
  return geo;
}

/**
 * The foliage sprite atlas, two squares side by side. Left (sprite 0): a leaf cluster - pointed
 * leaves fanned from the middle, darker midribs, brighter tips. Right (sprite 1): a fir sprig -
 * thin needles bursting from the middle. RGB is a shade multiplied onto the vertex colour; alpha
 * is cut in the shader.
 */
export function spriteAtlas(seed = 7) {
  const r = mulberry32(seed);
  const n = CARDS.texSize;
  const w = n * 2;
  const data = new Uint8Array(w * n * 4);
  const put = (x, y, shade) => {
    const k = (y * w + x) * 4;
    data[k] = data[k + 1] = data[k + 2] = Math.round(shade * 255);
    data[k + 3] = 255;
  };
  const leaves = Array.from({ length: CARDS.leaves }, (_, i) => {
    const a = (i / CARDS.leaves) * Math.PI * 2 + (r() - 0.5) * 0.7;
    const from = 0.04 + r() * 0.1;
    return { a, cx: 0.5 + Math.cos(a) * from, cy: 0.5 + Math.sin(a) * from, len: 0.3 + r() * 0.12, w: 0.09 + r() * 0.04 };
  });
  const needles = Array.from({ length: CARDS.needles }, () => {
    const a = r() * Math.PI * 2;
    return { a, from: r() * 0.1, len: 0.2 + r() * 0.22, w: 0.022 + r() * 0.014 };
  });
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const px = (x + 0.5) / n;
      const py = (y + 0.5) / n;
      let shade = 0;
      for (const L of leaves) {
        const dx = px - L.cx;
        const dy = py - L.cy;
        const u = (dx * Math.cos(L.a) + dy * Math.sin(L.a)) / L.len;
        const v = -dx * Math.sin(L.a) + dy * Math.cos(L.a);
        if (u <= 0 || u >= 1) continue;
        const half = L.w * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.9);
        if (Math.abs(v) >= half) continue;
        const rib = Math.abs(v) / half;
        shade = Math.max(shade, (0.72 + 0.28 * u) * (0.86 + 0.14 * Math.min(1, rib * 3)));
      }
      if (shade > 0) put(x, y, shade);
      let needle = 0;
      for (const N of needles) {
        const dx = px - 0.5;
        const dy = py - 0.5;
        const u = (dx * Math.cos(N.a) + dy * Math.sin(N.a) - N.from) / N.len;
        const v = -dx * Math.sin(N.a) + dy * Math.cos(N.a);
        if (u <= 0 || u >= 1) continue;
        if (Math.abs(v) >= N.w * (1 - u * 0.7)) continue;
        needle = Math.max(needle, 0.68 + 0.32 * u);
      }
      // A dense core so a sprig reads as a tuft, not a starburst.
      const core = Math.hypot(px - 0.5, py - 0.5);
      if (core < 0.17 + 0.05 * Math.sin(Math.atan2(py - 0.5, px - 0.5) * 9)) needle = Math.max(needle, 0.6 + core);
      if (needle > 0) put(n + x, y, needle);
    }
  }
  const tex = new THREE.DataTexture(data, w, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Camera-facing cards. Every vertex of a card carries the card's centre as its position and the
 * corner offset (rolled) in `corner`; the vertex shader spreads the corners along the camera's
 * axes, so a crown's silhouette breaks into leaves from every side. The normal is the card's
 * direction from its crown's centre, so the crown lights as one volume. `sprite` picks the atlas
 * half. Each card: { p, d, size, color }.
 */
function cardGeometry(list, sprite) {
  const position = [], normal = [], uv = [], corner = [], color = [], index = [];
  for (const card of list) {
    const roll = card.roll;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const first = position.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const ox = (u * 2 - 1) * card.size;
      const oy = (v * 2 - 1) * card.size;
      position.push(card.p.x, card.p.y, card.p.z);
      normal.push(card.d.x, card.d.y, card.d.z);
      uv.push((sprite + u) * 0.5, v);
      corner.push(ox * cr - oy * sr, ox * sr + oy * cr);
      color.push(card.color.r, card.color.g, card.color.b);
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  return geo;
}

/** Leaf cards over a clump's surface, pushed toward the top where a crown catches the eye. */
function leafCards(r, centre, radius, squash, colorHex, density = 1, grow = 1) {
  const count = Math.max(3, Math.round(CARDS.perArea * density * radius * radius));
  const base = new THREE.Color(colorHex).multiplyScalar(CARDS.lighten);
  const list = [];
  for (let i = 0; i < count; i += 1) {
    const y = THREE.MathUtils.clamp(r() * 2 - 1 + CARDS.upBias, -1, 1);
    const a = r() * Math.PI * 2;
    const ring = Math.sqrt(1 - y * y);
    const d = new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring);
    const p = d.clone().multiplyScalar(radius * CARDS.out);
    p.y *= squash;
    p.add(centre);
    list.push({ p, d, size: range(r, CARDS.size) * grow * radius / CARDS.sizeRef / 2, roll: r() * Math.PI * 2, color: base.clone().multiplyScalar(0.62 + 0.38 * (y * 0.5 + 0.5)) });
  }
  return cardGeometry(list, 0);
}

/**
 * Needle sprigs around a pine tier: a ring on the drooping rim (which is what breaks the cone
 * outline) and a sparser ring half-way up the slope.
 */
function needleCards(r, centre, tierRadius, tierHeight, rimY, colorHex) {
  const N = veg.trees.needles;
  const base = new THREE.Color(colorHex).multiplyScalar(N.lighten);
  const list = [];
  for (const [share, at, lift, shade] of [[1, N.rim, 0, 0.8], [N.upperShare, 0.55, 0.45, 1]]) {
    const count = Math.max(4, Math.round(N.perMetre * tierRadius * share * 2 * Math.PI));
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + r() * 0.4;
      const rad = tierRadius * at * range(r, [0.9, 1.05]);
      const p = new THREE.Vector3(centre.x + Math.cos(a) * rad, rimY + tierHeight * lift + range(r, [-0.15, 0.2]), centre.z + Math.sin(a) * rad);
      const d = new THREE.Vector3(Math.cos(a), N.normalUp + lift, Math.sin(a)).normalize();
      list.push({ p, d, size: range(r, N.size) / 2 * (0.6 + 0.4 * tierRadius / 2.5), roll: r() * Math.PI * 2, color: base.clone().multiplyScalar(shade * range(r, [0.9, 1.05])) });
    }
  }
  return cardGeometry(list, 1);
}

export function buildOak(seed, cfg) {
  const r = mulberry32(seed);
  const height = range(r, cfg.height);
  const radius = range(r, cfg.trunkRadius);
  const lean = { x: (r() - 0.5) * 0.8, z: (r() - 0.5) * 0.8 };
  const barkColor = new THREE.Color(cfg.bark);
  const bark = [trunk(r, height * 0.7, radius, lean, barkColor)];
  const leaves = [];
  const cards = [];

  const top = height * 0.62;
  const crown = new THREE.Vector3(lean.x * height * 0.08, top + 1.6, lean.z * height * 0.08);
  const count = Math.round(range(r, cfg.clumps));
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2 + r() * 0.8;
    const spread = i === 0 ? 0 : range(r, [1.6, 3.3]);
    const cr = range(r, cfg.clumpRadius) * (i === 0 ? 1.3 : 1);
    const centre = new THREE.Vector3(
      crown.x + Math.cos(a) * spread,
      top + range(r, [-0.4, 2.4]) + (i === 0 ? 1.8 : 0),
      crown.z + Math.sin(a) * spread,
    );
    const squash = range(r, [0.74, 0.9]);
    const hex = cfg.canopy[Math.floor(r() * cfg.canopy.length)];
    leaves.push(clump(r, centre, cr * CARDS.shell, squash, hex, CARDS.clumpDetail));
    cards.push(leafCards(r, centre, cr, squash, hex));
    if (i > 0) {
      const from = new THREE.Vector3(lean.x * top * 0.1, top * 0.72, lean.z * top * 0.1);
      bark.push(branch(from, centre.clone().lerp(from, 0.25), radius * 0.45, barkColor));
    }
  }
  return { bark: mergeGeometries(bark), leaves: mergeGeometries(leaves), cards: mergeGeometries(cards), height };
}

export function buildPine(seed, cfg) {
  const r = mulberry32(seed);
  const height = range(r, cfg.height);
  const radius = range(r, cfg.trunkRadius);
  const lean = { x: (r() - 0.5) * 0.3, z: (r() - 0.5) * 0.3 };
  const bark = [trunk(r, height * 0.92, radius, lean, new THREE.Color(cfg.bark))];
  const leaves = [];
  const cards = [];
  const tiers = Math.round(range(r, cfg.tiers));
  for (let i = 0; i < tiers; i += 1) {
    const t = i / (tiers - 1);
    const tr = THREE.MathUtils.lerp(cfg.tierRadius[1], cfg.tierRadius[0] * 0.45, t) * range(r, [0.9, 1.1]);
    const th = tr * 1.35;
    const y = height * (0.26 + t * 0.64);
    const geo = new THREE.ConeGeometry(tr, th, 14, 3, false);
    geo.rotateY(r() * Math.PI);
    // A ragged, drooping skirt: alternate the rim radius and pull the rim down.
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v += 1) {
      const py = pos.getY(v);
      if (py > -th / 2 + 1e-3) continue;
      const ang = Math.atan2(pos.getZ(v), pos.getX(v));
      const jag = 1 + 0.18 * Math.sin(ang * 7 + i) + 0.08 * Math.sin(ang * 13);
      pos.setX(v, pos.getX(v) * jag);
      pos.setZ(v, pos.getZ(v) * jag);
      pos.setY(v, py - tr * 0.12 * jag);
    }
    geo.translate(lean.x * t * height * 0.1, y, lean.z * t * height * 0.1);
    const centre = new THREE.Vector3(lean.x * t * height * 0.1, y - th * 0.15, lean.z * t * height * 0.1);
    const colorHex = cfg.canopy[Math.floor(r() * cfg.canopy.length)];
    const shade = (x, yy) => 0.45 + 0.55 * THREE.MathUtils.clamp((yy - (y - th / 2)) / th, 0, 1);
    // Pine tiers have no shell under their cards: they keep their size far away (grow 0).
    leaves.push(withCentre(sphericalNormals(finish(geo, new THREE.Color(colorHex), shade), centre, ROUND), centre, 0));
    cards.push(needleCards(r, centre, tr, th, y - th / 2 - tr * 0.1, colorHex));
  }
  return { bark: mergeGeometries(bark), leaves: mergeGeometries(leaves), cards: mergeGeometries(cards), height };
}

export function buildBirch(seed, cfg) {
  const r = mulberry32(seed);
  const height = range(r, cfg.height);
  const radius = range(r, cfg.trunkRadius);
  const lean = { x: (r() - 0.5) * 1.2, z: (r() - 0.5) * 1.2 };
  const barkColor = new THREE.Color(cfg.bark);
  const bark = [trunk(r, height * 0.85, radius, lean, barkColor)];
  const leaves = [];
  const cards = [];
  const count = Math.round(range(r, cfg.clumps));
  for (let i = 0; i < count; i += 1) {
    const cr = range(r, cfg.clumpRadius);
    const centre = new THREE.Vector3(
      (r() - 0.5) * 1.8 + lean.x * height * 0.1,
      height * range(r, [0.5, 0.92]),
      (r() - 0.5) * 1.8 + lean.z * height * 0.1,
    );
    const hex = cfg.canopy[Math.floor(r() * cfg.canopy.length)];
    leaves.push(clump(r, centre, cr * CARDS.shell, 1.15, hex, CARDS.clumpDetail));
    cards.push(leafCards(r, centre, cr, 1.15, hex));
  }
  return { bark: mergeGeometries(bark), leaves: mergeGeometries(leaves), cards: mergeGeometries(cards), height };
}

/** A bush: two to four low leaf clumps and their cards, no trunk. */
export function buildBush(seed, cfg) {
  const r = mulberry32(seed);
  const leaves = [];
  const cards = [];
  const count = Math.round(range(r, cfg.clumps));
  for (let i = 0; i < count; i += 1) {
    const cr = range(r, cfg.clumpRadius);
    const a = r() * Math.PI * 2;
    const spread = i === 0 ? 0 : range(r, [0.4, 0.9]);
    const centre = new THREE.Vector3(Math.cos(a) * spread, cr * range(r, [0.55, 0.8]), Math.sin(a) * spread);
    const hex = cfg.canopy[Math.floor(r() * cfg.canopy.length)];
    leaves.push(clump(r, centre, cr * CARDS.shell, 0.8, hex, 1));
    cards.push(leafCards(r, centre, cr, 0.8, hex, cfg.cardDensity, cfg.cardGrow));
  }
  return { bark: null, leaves: mergeGeometries(leaves), cards: mergeGeometries(cards), height: 1.5 };
}

export const TREE_BUILDERS = { oak: buildOak, pine: buildPine, birch: buildBirch, bush: buildBush, rockSmall: buildRock, rockMedium: buildRock, rockLarge: buildRock,
  fern: buildFern, log: buildLog, mushrooms: buildMushrooms };

// Wayside props placed by the map itself, not by hand (HANDOFF E1): a signpost wherever roads
// meet, and stepping stones wherever a road runs into the river. Everything merges into the
// village's one mesh and material, so the whole lot costs a single draw and no new shader.
import * as THREE from 'three/webgpu';
import { signpost } from '../art/props.js';
import { buildRock } from '../art/rocks.js';
import { polylineDistance } from './heightfield.js';
import { mulberry32 } from './noise.js';
import cfg from '../../data/props.json';
import emberwick from '../../data/emberwick.json';
import { record, gapUnder } from './placed.js';

const place = (geo, x, y, z, yaw) => geo.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
  new THREE.Vector3(1, 1, 1),
));

/** Where two or more roads share a point: a fork worth signing. */
function forks(roads) {
  const seen = new Map();
  roads.forEach((road, ri) => {
    for (const end of [road.points[0], road.points[road.points.length - 1]]) {
      const key = `${end[0]}:${end[1]}`;
      if (!seen.has(key)) seen.set(key, { at: end, roads: new Set() });
      seen.get(key).roads.add(ri);
    }
  });
  return [...seen.values()].filter((f) => f.roads.size >= 2);
}

/** The direction a road leaves `at`, as a yaw. */
function armsAt(roads, fork) {
  const out = [];
  for (const ri of fork.roads) {
    const pts = roads[ri].points;
    const head = pts[0][0] === fork.at[0] && pts[0][1] === fork.at[1];
    const a = head ? pts[0] : pts[pts.length - 1];
    const b = head ? pts[1] : pts[pts.length - 2];
    out.push({ yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), name: roads[ri].id });
  }
  return out;
}

/** Points where a road segment crosses the river's centre line. */
function crossings(roads, river) {
  const hits = [];
  const cross = (p1, p2, p3, p4) => {
    const den = (p1[0] - p2[0]) * (p3[1] - p4[1]) - (p1[1] - p2[1]) * (p3[0] - p4[0]);
    if (Math.abs(den) < 1e-9) return null;
    const t = ((p1[0] - p3[0]) * (p3[1] - p4[1]) - (p1[1] - p3[1]) * (p3[0] - p4[0])) / den;
    const u = ((p1[0] - p3[0]) * (p1[1] - p2[1]) - (p1[1] - p3[1]) * (p1[0] - p2[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
  };
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i += 1) {
      for (let j = 0; j < river.points.length - 1; j += 1) {
        const at = cross(road.points[i], road.points[i + 1], river.points[j], river.points[j + 1]);
        if (!at) continue;
        const d = Math.hypot(road.points[i + 1][0] - road.points[i][0], road.points[i + 1][1] - road.points[i][1]) || 1;
        hits.push({ at, dir: [(road.points[i + 1][0] - road.points[i][0]) / d, (road.points[i + 1][1] - road.points[i][1]) / d] });
      }
    }
  }
  return hits;
}

export function buildWayside(field, scene, physics, material) {
  const r = mulberry32(cfg.seed);
  const colors = emberwick.colors;
  const roads = field.cfg.roads;
  const pieces = [];
  const counts = { signposts: 0, stones: 0 };

  for (const fork of forks(roads)) {
    const [fx, fz] = fork.at;
    // Off to the side of the junction, never in the road or on the village hearth.
    const off = cfg.signposts.offset;
    const x = fx + Math.cos(fork.roads.size) * off;
    const z = fz + Math.sin(fork.roads.size) * off;
    // Fences carry from/to instead of a point, so only check the props that stand somewhere.
    if (emberwick.props.some((p) => p.at && Math.hypot(p.at[0] - x, p.at[1] - z) < cfg.signposts.clearProps)) continue;
    const y = field.heightAt(x, z);
    const built = signpost(colors, r, armsAt(roads, fork).map((a) => a.yaw));
    pieces.push(place(built.geo, x, y, z, 0));
    record('signpost', `signpost ${fx},${fz}`, built.geo);
    physics.addCylinder({ x, y: y + 1.2, z }, 1.2, built.radius);
    counts.signposts += 1;
  }

  for (const hit of crossings(roads, field.cfg.river)) {
    const [cx, cz] = hit.at;
    const { along } = polylineDistance(cx, cz, field.cfg.river.points);
    const surface = field.riverSurfaceAt(along);
    const half = (field.cfg.river.halfWidth + cfg.stones.beyond);
    const n = Math.max(2, Math.round((half * 2) / cfg.stones.spacing));
    for (let i = 0; i <= n; i += 1) {
      const t = (i / n) * 2 - 1;
      const x = cx + hit.dir[0] * t * half + (r() - 0.5) * cfg.stones.jitter;
      const z = cz + hit.dir[1] * t * half + (r() - 0.5) * cfg.stones.jitter;
      const bed = field.heightAt(x, z);
      // A stone only where it would actually stand proud of the water, not on the dry bank.
      if (surface - bed < cfg.stones.minDepth) continue;
      const geo = buildRock(cfg.seed + i * 31, cfg.stones.shape).bark;
      // Stand each slab on the bed and stretch it so its top clears the water by `rise`.
      geo.computeBoundingBox();
      const tall = geo.boundingBox.max.y - geo.boundingBox.min.y;
      geo.scale(1, Math.max(0.5, (surface - bed + cfg.stones.rise) / (tall || 1)), 1);
      pieces.push(place(colourAs(geo, colors.stone), x, bed, z, r() * Math.PI));
      // A sloping bed: settle the slab onto the lowest bed under it.
      const gap = gapUnder(geo, field.heightAt);
      if (gap > 0) geo.translate(0, -gap, 0);
      record('stone', `stone ${Math.round(cx)},${Math.round(cz)}#${i}`, geo);
      counts.stones += 1;
    }
  }

  if (!pieces.length) return { group: null, ...counts };
  const geo = mergeAll(pieces);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'wayside';
  scene.add(mesh);
  return { mesh, ...counts };
}

/** Rocks carry their own vertex colours; restate them in the village material's terms. */
function colourAs(geo, hex) {
  const c = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const ids = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const shade = 0.82 + 0.18 * (geo.attributes.color ? geo.attributes.color.getY(i) : 0.5);
    colors[i * 3] = c.r * shade; colors[i * 3 + 1] = c.g * shade; colors[i * 3 + 2] = c.b * shade;
    ids[i] = 2;   // SURFACE.stone
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('surface', new THREE.BufferAttribute(ids, 1));
  if (!geo.index) geo.setIndex(Array.from({ length: count }, (_, i) => i));
  return geo;
}

function mergeAll(pieces) {
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'color', 'surface'];
  const sizes = { position: 3, normal: 3, color: 3, surface: 1 };
  const total = pieces.reduce((n, g) => n + g.attributes.position.count, 0);
  const data = Object.fromEntries(names.map((n) => [n, new Float32Array(total * sizes[n])]));
  const index = [];
  let base = 0;
  for (const g of pieces) {
    const count = g.attributes.position.count;
    for (const n of names) data[n].set(g.attributes[n].array, base * sizes[n]);
    for (const i of g.index.array) index.push(base + i);
    base += count;
  }
  for (const n of names) out.setAttribute(n, new THREE.BufferAttribute(data[n], sizes[n]));
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}

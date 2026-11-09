// Scatters trees across Hearthvale by biome, instances them in map chunks (so frustum
// culling and the shadow pass skip whole chunks), sways their canopies in the wind, and
// gives every trunk a physics collider.
//
// Instancing is hand-rolled: a tree is a position, a uniform scale and a yaw, so the vertex
// shader rotates and offsets each vertex itself. three's generic InstancedMesh indexed a
// uniform-buffer matrix array and inverted a 3x3 matrix per vertex for normals, which cost
// the forest 16 ms a frame at the village vista (measured 2026-09-19) for about a million
// triangles. It also gave every chunk its own shader; this path has one.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionLocal, normalLocal, time, sin, cos, vec3, float, smoothstep, vertexColor, transformNormalToView,
  texture, uv, cameraWorldMatrix, cameraPosition, positionWorld, normalize, pow, max, dot, clamp, fract,
} from 'three/tsl';
import veg from '../../data/vegetation.json';
import { createNoise, mulberry32 } from './noise.js';
import { TREE_BUILDERS, spriteAtlas } from '../art/trees.js';
import { polylineDistance } from './heightfield.js';
import { stylize, brush, style } from '../render/stylized.js';
import { underside } from './placed.js';

const cfg = veg.trees;

const range2 = (r, [a, b]) => a + r() * (b - a);

function pickVariant(weights, r) {
  const entries = Object.entries(weights);
  let roll = r() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [name, w] of entries) { roll -= w; if (roll <= 0) return name; }
  return entries[entries.length - 1][0];
}

/** Rotates a local vector about Y by the instance yaw. */
const rotY = (v, yaw) => {
  const c = cos(yaw);
  const s = sin(yaw);
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
};

function makeMaterials() {
  const inst = attribute('inst', 'vec4');      // world x, y, z and uniform scale
  const yaw = attribute('yaw', 'float');
  const phase = attribute('phase', 'float');
  const placed = (local) => rotY(local.mul(inst.w), yaw).add(inst.xyz);

  const bark = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  bark.colorNode = vertexColor().rgb.mul(brush(positionLocal, 'tree'));
  stylize(bark);
  // Floor dressing (ferns, mushrooms: per-vertex fade = 1) shrinks away between lod.floorFade m.
  const L = cfg.lod;
  const toCam = cameraPosition.sub(inst.xyz).length();
  const floorGone = attribute('fade', 'float').mul(smoothstep(L.floorFade[0], L.floorFade[1], toCam));
  bark.positionNode = placed(positionLocal.mul(float(1).sub(floorGone)));
  bark.normalNode = transformNormalToView(rotY(normalLocal, yaw));

  const leaves = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0 });
  leaves.colorNode = vertexColor().rgb.mul(brush(positionLocal, 'tree'));
  stylize(leaves);
  // Sway grows with height up the tree; each instance has its own phase so a forest does not
  // move as one block.
  const sway = () => {
    const h = smoothstep(float(2), float(14), positionLocal.y);
    const t = time.mul(cfg.wind.speed).add(phase);
    return vec3(sin(t).mul(0.7).add(sin(t.mul(2.3)).mul(0.3)), 0, cos(t.mul(0.8)).mul(0.5)).mul(h).mul(cfg.wind.amplitude);
  };
  // Far crowns: the solid clump sits shrunk under its leaf cards; as the cards fade with distance
  // (cards.farFade) it grows back to full size, so a far tree keeps its crown (lod.crownGrow is
  // the share of that growth used).
  const swell = attribute('grow', 'float').mul(smoothstep(cfg.cards.farFade[0], cfg.cards.farFade[1], toCam)).mul(L.crownGrow);
  const grown = positionLocal.add(positionLocal.sub(attribute('centre', 'vec3')).mul(swell));
  leaves.positionNode = Fn(() => placed(grown).add(sway()))();
  leaves.normalNode = transformNormalToView(rotY(normalLocal, yaw));

  // Leaf cards: billboards spread along the camera's right and up axes, a leaf-cluster sprite
  // alpha-cut, a per-tree hue nudge, a flutter, and sun shining through when looked into.
  const c = cfg.cards;
  const sprite = texture(spriteAtlas(), uv());
  const cards = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide, alphaTest: c.alphaTest });
  const hue = fract(phase.mul(7.31)).sub(0.5).mul(c.hueJitter);
  const tint = vec3(float(1).add(hue), float(1).add(hue.mul(0.35)), float(1).sub(hue));
  // No brush here: the sprite is the texture, and a per-fragment Worley under overdraw cost ~1 ms.
  cards.colorNode = vertexColor().rgb.mul(sprite.rgb).mul(tint);
  cards.opacityNode = sprite.a;
  stylize(cards);
  cards.positionNode = Fn(() => {
    const toCam = cameraPosition.sub(inst.xyz);
    const far = float(1).sub(smoothstep(c.farFade[0], c.farFade[1], toCam.length()));
    // Cards on the crown's far side hide behind its clump; collapsing them saves the overdraw.
    const facing = smoothstep(c.backCull[0], c.backCull[1], dot(rotY(normalLocal, yaw), normalize(toCam)));
    const corner = attribute('corner', 'vec2').mul(inst.w).mul(far).mul(facing);
    const right = cameraWorldMatrix.element(0).xyz;
    const up = cameraWorldMatrix.element(1).xyz;
    const flutter = sin(time.mul(c.flutterSpeed).add(positionLocal.x.mul(3.1)).add(positionLocal.z.mul(2.3)).add(phase)).mul(c.flutter);
    return placed(positionLocal).add(sway()).add(right.mul(corner.x)).add(up.mul(corner.y.add(flutter)));
  })();
  cards.normalNode = transformNormalToView(rotY(normalLocal, yaw));
  const view = normalize(positionWorld.sub(cameraPosition));
  const through = pow(max(dot(view, style.sunDir), 0), 4).mul(c.translucency).mul(clamp(style.sunDir.y.mul(4), 0, 1));
  cards.emissiveNode = vertexColor().rgb.mul(sprite.rgb).mul(through);
  return { bark, leaves, cards };
}

/** A shape geometry as an instanced geometry carrying one chunk's placements. */
function instanced(shape, list, phases) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.copy(shape);
  const inst = new Float32Array(list.length * 4);
  const yaw = new Float32Array(list.length);
  list.forEach((p, i) => {
    inst[i * 4] = p.x; inst[i * 4 + 1] = p.y; inst[i * 4 + 2] = p.z; inst[i * 4 + 3] = p.scale;
    yaw[i] = p.rot;
  });
  geo.setAttribute('inst', new THREE.InstancedBufferAttribute(inst, 4));
  geo.setAttribute('yaw', new THREE.InstancedBufferAttribute(yaw, 1));
  geo.setAttribute('phase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.instanceCount = list.length;
  // Bounds cover every placement plus the tallest tree, so the chunk culls as one.
  const box = new THREE.Box3();
  for (const p of list) box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  sphere.radius += cfg.boundsPadding;
  geo.boundingSphere = sphere;
  return geo;
}

export function buildForest(field, scene, physics) {
  const started = performance.now();
  const noise = createNoise(cfg.seed);
  const rMain = mulberry32(cfg.seed);
  const r = rMain;
  const avoid = cfg.avoid;
  const hv = field.cfg;

  // Pre-build every shape once.
  const shapes = {};
  for (const [name, v] of Object.entries(cfg.variants)) {
    shapes[name] = Array.from({ length: v.shapes }, (_, i) => TREE_BUILDERS[name](cfg.seed + i * 977 + name.length * 31, v));
  }

  // Every bark geometry carries 'fade' (1 = floor dressing that culls far away) and every leaf
  // geometry 'centre'/'grow' (far crowns), so all share one shader.
  // Each shape's underside in its own frame. A placement stands on the LOWEST ground under it, so
  // a rock on a cliff or a log across a slope never shows daylight under its downhill side.
  const feet = Object.fromEntries(Object.entries(shapes).map(([name, list]) => [name, list.map((s) => underside(s.bark || s.leaves))]));
  const seat = (p) => {
    const f = feet[p.variant][p.shape];
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    let low = Infinity;
    for (const [lx, lz] of f.points) low = Math.min(low, field.heightAt(p.x + (lx * c + lz * s) * p.scale, p.z + (lz * c - lx * s) * p.scale));
    const drop = Math.max(0, p.y - (low - 0.25));
    p.y -= drop;
    return drop;
  };

  for (const [name, list] of Object.entries(shapes)) {
    for (const shape of list) {
      if (shape.bark && !shape.bark.attributes.fade) {
        const n = shape.bark.attributes.position.count;
        shape.bark.setAttribute('fade', new THREE.BufferAttribute(new Float32Array(n).fill(cfg.variants[name].farCull ? 1 : 0), 1));
      }
      if (shape.leaves && !shape.leaves.attributes.grow) {
        const n = shape.leaves.attributes.position.count;
        shape.leaves.setAttribute('centre', new THREE.BufferAttribute(shape.leaves.attributes.position.array.slice(), 3));
        shape.leaves.setAttribute('grow', new THREE.BufferAttribute(new Float32Array(n), 1));
      }
    }
  }

  const blockedPoints = [
    ...hv.gates.map((g) => ({ x: g.position[0], z: g.position[1], r: avoid.gateRadius })),
    { x: hv.spawn[0], z: hv.spawn[1], r: avoid.spawnRadius },
    // Open ground around landmarks (data/hearthvale.json clearings).
    ...(hv.clearings || []).map((c) => ({ x: c.at[0], z: c.at[1], r: c.radius })),
  ];

  const placements = [];   // { variant, shape, x, y, z, rot, scale }
  for (const biome of cfg.biomes) {
    const s = biome.spacing;
    // A biome with its own seed draws from its own stream, so adding one never moves the
    // placements of the biomes and set pieces that already exist.
    const r = biome.seed ? mulberry32(biome.seed) : rMain;
    for (let gz = -field.half; gz < field.half; gz += s) {
      for (let gx = -field.half; gx < field.half; gx += s) {
        const x = gx + r() * s;
        const z = gz + r() * s;
        const zone = field.zoneAt(x, z);
        if (zone && avoid.zones.includes(zone.id)) continue;
        const sp = field.splatAt(x, z);
        if (sp.road > avoid.road || (!biome.allowSand && sp.sand > avoid.sand)) continue;
        const n = field.normalAt(x, z);
        const slope = Math.sqrt(1 - n.y * n.y) / Math.max(n.y, 0.01);
        if (slope > (biome.maxSlope ?? avoid.maxSlope)) continue;
        if (biome.slope && (slope < biome.slope[0] || slope > biome.slope[1])) continue;
        // River banks: a band of distance from the river's centre line.
        if (biome.river) {
          const d = polylineDistance(x, z, hv.river.points).d;
          if (d < biome.river[0] || d > biome.river[1]) continue;
        }
        const y = field.heightAt(x, z);

        if (biome.wilds) {
          if (zone || y < biome.minHeight || y > biome.maxHeight) continue;
        } else if (sp[biome.splat] < biome.minWeight || sp[biome.splat] > (biome.maxWeight ?? Infinity)) {
          continue;
        }
        // Clearings: a noise field punches open glades so forests have shape.
        if (noise.fbm(x * biome.clearingScale, z * biome.clearingScale, 3) < biome.clearingCut) continue;
        if (blockedPoints.some((p) => Math.hypot(p.x - x, p.z - z) < p.r)) continue;

        const variant = pickVariant(biome.variants, r);
        placements.push({
          variant,
          shape: Math.floor(r() * shapes[variant].length),
          x, y: y - 0.25, z,
          rot: r() * Math.PI * 2,
          scale: 0.8 + r() * 0.45,
        });
        // One that would have to sink deeper than avoid.maxSeat stands on a cliff face: drop it.
        if (seat(placements[placements.length - 1]) > avoid.maxSeat) placements.pop();
      }
    }
  }

  // Set pieces: a wall of big rocks across the road at a gate (the Boulder Gate; G3's Smash
  // clears the placements tagged with its id).
  for (const wall of cfg.walls || []) {
    const gate = hv.gates.find((g) => g.id === wall.gate);
    if (!gate) continue;
    const [gx, gz] = gate.position;
    // Wall runs across the nearest road segment's direction.
    let best = { d: Infinity, tx: 1, tz: 0 };
    for (const road of hv.roads) {
      for (let k = 0; k < road.points.length - 1; k += 1) {
        const [ax, az] = road.points[k];
        const [bx, bz] = road.points[k + 1];
        const d = polylineDistance(gx, gz, [road.points[k], road.points[k + 1]]).d;
        if (d < best.d) { const len = Math.hypot(bx - ax, bz - az); best = { d, tx: (bx - ax) / len, tz: (bz - az) / len }; }
      }
    }
    for (let k = 0; k < wall.count; k += 1) {
      const t = (k - (wall.count - 1) / 2) * wall.spacing;
      const x = gx - best.tz * t + (r() - 0.5) * 0.6;
      const z = gz + best.tx * t + (r() - 0.5) * 0.6;
      placements.push({
        variant: wall.variant, shape: Math.floor(r() * shapes[wall.variant].length),
        x, y: field.heightAt(x, z) - 0.25, z, rot: r() * Math.PI * 2, scale: range2(r, wall.scale), gate: wall.gate,
      });
      seat(placements[placements.length - 1]);
    }
  }

  // Bucket by chunk + variant + shape; each bucket becomes a bark mesh and a leaf mesh.
  const chunkSize = field.size / cfg.chunks;
  const buckets = new Map();
  for (const p of placements) {
    const cx = Math.min(cfg.chunks - 1, Math.floor((p.x + field.half) / chunkSize));
    const cz = Math.min(cfg.chunks - 1, Math.floor((p.z + field.half) / chunkSize));
    const key = `${cx}:${cz}:${p.variant}:${p.shape}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
  }

  const materials = makeMaterials();
  const group = new THREE.Group();
  group.name = 'forest';
  let meshes = 0;

  for (const [key, list] of buckets) {
    const [, , variant, shapeIndex] = key.split(':');
    const shape = shapes[variant][Number(shapeIndex)];
    const phases = new Float32Array(list.length);
    list.forEach((p, i) => { phases[i] = (p.x * 0.13 + p.z * 0.07) % (Math.PI * 2); });
    for (const [part, material] of [['bark', materials.bark], ['leaves', materials.leaves], ['cards', materials.cards]]) {
      if (!shape[part]) continue;
      const mesh = new THREE.Mesh(instanced(shape[part], list, phases), material);
      // Gate pieces remember where they live, so a gate ability can remove them (gates.js).
      list.forEach((p, i) => { if (p.gate) (p.slots ??= []).push({ geo: mesh.geometry, index: i }); });
      // Cards cast no shadow: the clump inside them already does, and alpha-cut shadows cost.
      // Floor dressing (ferns, mushrooms) opts out with `castShadow: false`: its fine shapes cost
      // the shadow pass and read as noise in the map.
      mesh.castShadow = part !== 'cards' && cfg.variants[variant].castShadow !== false;
      mesh.receiveShadow = true;
      mesh.name = `${part}-${key}`;
      group.add(mesh);
      meshes += 1;
    }
  }
  scene.add(group);

  // Trunk colliders, so trees are solid to walk into.
  if (physics) {
    for (const p of placements) {
      if (!cfg.variants[p.variant].collider) continue;
      const box = shapes[p.variant][p.shape].box;
      if (box) {
        // Lying shapes (logs) get a box turned by the instance yaw, not an upright post.
        p.collider = physics.addBox({ x: p.x, y: p.y + box.cy * p.scale, z: p.z },
          { hx: box.hx * p.scale, hy: box.hy * p.scale, hz: box.hz * p.scale }, p.rot);
        continue;
      }
      // Rocks size their collider from the shape itself; trees from the variant.
      const radius = (shapes[p.variant][p.shape].collider ?? cfg.variants[p.variant].collider) * p.scale;
      p.collider = physics.addCylinder({ x: p.x, y: p.y + 2, z: p.z }, 2, radius);
    }
  }

  const counts = {};
  for (const p of placements) counts[p.variant] = (counts[p.variant] || 0) + 1;
  return { group, placements, counts, meshes, feet, ms: Math.round(performance.now() - started) };
}

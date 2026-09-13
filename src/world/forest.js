// Scatters trees across Hearthvale by biome, instances them in map chunks (so frustum
// culling and the shadow pass skip whole chunks), sways their canopies in the wind, and
// gives every trunk a physics collider.
import * as THREE from 'three/webgpu';
import { attribute, positionLocal, time, sin, cos, vec3, float, smoothstep, vertexColor } from 'three/tsl';
import veg from '../../data/vegetation.json';
import { createNoise, mulberry32 } from './noise.js';
import { TREE_BUILDERS } from '../art/trees.js';

const cfg = veg.trees;

function pickVariant(weights, r) {
  const entries = Object.entries(weights);
  let roll = r() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [name, w] of entries) { roll -= w; if (roll <= 0) return name; }
  return entries[entries.length - 1][0];
}

function makeMaterials() {
  const bark = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  bark.colorNode = vertexColor();

  const leaves = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0 });
  leaves.colorNode = vertexColor();
  // Sway grows with height up the tree; each instance has its own phase so a forest does not
  // move as one block.
  const phase = attribute('phase', 'float');
  const h = smoothstep(float(2), float(14), positionLocal.y);
  const t = time.mul(cfg.wind.speed).add(phase);
  const sway = vec3(sin(t).mul(0.7).add(sin(t.mul(2.3)).mul(0.3)), 0, cos(t.mul(0.8)).mul(0.5));
  leaves.positionNode = positionLocal.add(sway.mul(h).mul(cfg.wind.amplitude));
  return { bark, leaves };
}

export function buildForest(field, scene, physics) {
  const started = performance.now();
  const noise = createNoise(cfg.seed);
  const r = mulberry32(cfg.seed);
  const avoid = cfg.avoid;
  const hv = field.cfg;

  // Pre-build every shape once.
  const shapes = {};
  for (const [name, v] of Object.entries(cfg.variants)) {
    shapes[name] = Array.from({ length: v.shapes }, (_, i) => TREE_BUILDERS[name](cfg.seed + i * 977 + name.length * 31, v));
  }

  const blockedPoints = [
    ...hv.gates.map((g) => ({ x: g.position[0], z: g.position[1], r: avoid.gateRadius })),
    { x: hv.spawn[0], z: hv.spawn[1], r: avoid.spawnRadius },
  ];

  const placements = [];   // { variant, shape, x, y, z, rot, scale }
  for (const biome of cfg.biomes) {
    const s = biome.spacing;
    for (let gz = -field.half; gz < field.half; gz += s) {
      for (let gx = -field.half; gx < field.half; gx += s) {
        const x = gx + r() * s;
        const z = gz + r() * s;
        const zone = field.zoneAt(x, z);
        if (zone && avoid.zones.includes(zone.id)) continue;
        const sp = field.splatAt(x, z);
        if (sp.road > avoid.road || sp.sand > avoid.sand) continue;
        const n = field.normalAt(x, z);
        const slope = Math.sqrt(1 - n.y * n.y) / Math.max(n.y, 0.01);
        if (slope > avoid.maxSlope) continue;
        const y = field.heightAt(x, z);

        if (biome.wilds) {
          if (zone || y < biome.minHeight || y > biome.maxHeight) continue;
        } else if (sp[biome.splat] < biome.minWeight) {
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
      }
    }
  }

  // Bucket by chunk + variant + shape; each bucket becomes two InstancedMeshes.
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
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let meshes = 0;

  for (const [key, list] of buckets) {
    const [, , variant, shapeIndex] = key.split(':');
    const shape = shapes[variant][Number(shapeIndex)];
    const phases = new Float32Array(list.length);
    const barkMesh = new THREE.InstancedMesh(shape.bark, materials.bark, list.length);
    const leafGeo = shape.leaves.clone();
    leafGeo.setAttribute('phase', new THREE.InstancedBufferAttribute(phases, 1));
    const leafMesh = new THREE.InstancedMesh(leafGeo, materials.leaves, list.length);
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.scale, p.scale, p.scale));
      barkMesh.setMatrixAt(i, m);
      leafMesh.setMatrixAt(i, m);
      phases[i] = (p.x * 0.13 + p.z * 0.07) % (Math.PI * 2);
    });
    for (const mesh of [barkMesh, leafMesh]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      meshes += 1;
    }
  }
  scene.add(group);

  // Trunk colliders, so trees are solid to walk into.
  if (physics) {
    for (const p of placements) {
      const radius = cfg.variants[p.variant].collider * p.scale;
      physics.addCylinder({ x: p.x, y: p.y + 2, z: p.z }, 2, radius);
    }
  }

  const counts = {};
  for (const p of placements) counts[p.variant] = (counts[p.variant] || 0) + 1;
  return { group, placements, counts, meshes, ms: Math.round(performance.now() - started) };
}

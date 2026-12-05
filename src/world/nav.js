// Recast navigation mesh (UPGRADE-PLAN step 4; on by default, ?nonav turns it off). Creatures steer straight at
// their goal and turn away when a wall blocks them; around a long house that means sliding along it
// until the stuck guard gives up. With a nav mesh a goal-seeking creature steers at the next corner
// of a real path instead. Built once at boot from the terrain heights plus every static box/cylinder
// collider (houses, rocks, pillars, gate walls), so it never has to be kept in sync by hand.
// Not rebuilt when a gate opens - a known limit (paths through an opened gate fall back to
// steering straight).
import RAPIER from '@dimforge/rapier3d-compat';
import { init, NavMeshQuery, importNavMesh } from 'recast-navigation';
import { waterAt } from './depth.js';
import WATER from '../../data/water.json';
import cfg from '../../data/nav.json';

const BOX = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
const BOX_TRIS = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];

function rotate(q, x, y, z) {
  const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z;
  const iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
  return [ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x];
}

/** Terrain + collider triangles for recast. */
function geometry(field, physics) {
  const pos = [], idx = [];
  const s = cfg.terrainStep, n = Math.floor(field.size / s), h = field.size / 2;
  for (let j = 0; j <= n; j += 1) for (let i = 0; i <= n; i += 1) {
    const x = -h + i * s, z = -h + j * s;
    pos.push(x, field.heightAt(x, z), z);
  }
  const wet = (x, z) => waterAt(field, x, z).depth > WATER.swim.depth;
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const x = -h + (i + 0.5) * s, z = -h + (j + 0.5) * s;
    if (wet(x, z)) continue;
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);   // counter-clockwise from above, so the ground faces up
  }
  let solids = 0;
  physics.world.forEachCollider((col) => {
    const type = col.shapeType();
    if (type !== RAPIER.ShapeType.Cuboid && type !== RAPIER.ShapeType.Cylinder) return;
    const t = col.translation(), q = col.rotation(), base = pos.length / 3;
    if (type === RAPIER.ShapeType.Cuboid) {
      const e = col.halfExtents();
      for (const [x, y, z] of BOX) { const p = rotate(q, x * e.x, y * e.y, z * e.z); pos.push(t.x + p[0], t.y + p[1], t.z + p[2]); }
      for (const k of BOX_TRIS) idx.push(base + k);
    } else {
      const r = col.radius(), hh = col.halfHeight(), m = cfg.cylinderSides;
      for (let k = 0; k < m; k += 1) {
        const a = (k / m) * Math.PI * 2;
        for (const y of [-hh, hh]) { const p = rotate(q, Math.cos(a) * r, y, Math.sin(a) * r); pos.push(t.x + p[0], t.y + p[1], t.z + p[2]); }
      }
      for (let k = 0; k < m; k += 1) {
        const a0 = base + k * 2, a1 = base + ((k + 1) % m) * 2;
        idx.push(a0, a1, a0 + 1, a1, a1 + 1, a0 + 1);
      }
      // Top cap as a fan (walkable top is harmless: it is unreachable, the sides block the ground).
      for (let k = 1; k < m - 1; k += 1) idx.push(base + 1, base + (k + 1) * 2 + 1, base + k * 2 + 1);
    }
    solids += 1;
  });
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), solids };
}

/**
 * Builds the nav mesh: triangles here (~0.3 s), recast generation in navWorker.js (~4.5 s, off the
 * main thread). Resolves to a Nav, or null (and logs why) if recast fails - the game runs without it.
 */
export async function buildNav(field, physics) {
  const t0 = performance.now();
  await init();
  const { positions, indices, solids } = geometry(field, physics);
  const triangles = indices.length / 3;   // read before the buffers are handed to the worker
  const c = cfg.cell, ch = cfg.cellHeight;
  const config = {
    cs: c, ch, tileSize: cfg.tileSize, borderSize: Math.ceil(cfg.agentRadius / c) + 3,
    walkableSlopeAngle: cfg.slopeDeg,
    walkableHeight: Math.ceil(cfg.agentHeight / ch), walkableClimb: Math.floor(cfg.agentClimb / ch),
    walkableRadius: Math.ceil(cfg.agentRadius / c),
    maxEdgeLen: Math.round(cfg.maxEdgeLen / c), maxSimplificationError: cfg.maxSimplificationError,
    minRegionArea: cfg.minRegionArea, mergeRegionArea: cfg.mergeRegionArea, maxVertsPerPoly: 6,
    detailSampleDist: 6, detailSampleMaxError: 1,
  };
  const mainMs = performance.now() - t0;
  const worker = new Worker(new URL('./navWorker.js', import.meta.url), { type: 'module' });
  const reply = await new Promise((resolve) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (e) => resolve({ error: e.message });
    worker.postMessage({ positions, indices, config }, [positions.buffer, indices.buffer]);
  });
  worker.terminate();
  if (reply.error) { console.warn('nav mesh failed', reply.error); return null; }
  const { navMesh } = importNavMesh(reply.bytes);
  const he = { x: cfg.halfExtents[0], y: cfg.halfExtents[1], z: cfg.halfExtents[2] };
  const query = new NavMeshQuery(navMesh, { defaultQueryHalfExtents: he });
  return new Nav(field, navMesh, query, {
    ms: performance.now() - t0, mainMs: Math.round(mainMs), generate: Math.round(reply.generate), triangles, solids,
  });
}

export class Nav {
  constructor(field, navMesh, query, stats) {
    this.field = field;
    this.navMesh = navMesh;
    this.query = query;
    this.stats = stats;
    this.enabled = true;
    this.queries = 0;
  }

  /**
   * The point an agent should steer at to reach `goal`: the next corner of a path, cached on
   * `memo` (one per agent) and refreshed every cfg.repath s or when the goal moves. Returns the
   * goal itself when the nav mesh finds no path (the caller's straight steering takes over).
   * memo.left is the path length still to walk plus any gap from the path's end to the goal (m),
   * for the caller's stuck guard.
   */
  steer(memo, from, goal, dt) {
    if (!this.enabled) return goal;
    memo.age = (memo.age ?? Infinity) + dt;
    const moved = !memo.goal || Math.hypot(goal.x - memo.goal.x, goal.z - memo.goal.z) > cfg.repathMove;
    if (moved || memo.age >= cfg.repath) {
      memo.age = 0;
      memo.goal = { x: goal.x, z: goal.z };
      this.queries += 1;
      const f = this.field;
      const r = this.query.computePath({ x: from.x, y: f.heightAt(from.x, from.z), z: from.z }, { x: goal.x, y: f.heightAt(goal.x, goal.z), z: goal.z });
      memo.path = r.success && r.path.length > 1 ? r.path : null;
      memo.next = 1;
      // A goal off the mesh (inside a house) gives a path to the closest reachable point: the gap
      // left over counts as distance still to go, so a caller's stuck guard sees no progress there.
      const end = memo.path && memo.path[memo.path.length - 1];
      memo.gap = end ? Math.hypot(end.x - goal.x, end.z - goal.z) : 0;
    }
    const p = memo.path;
    if (!p) return goal;
    while (memo.next < p.length - 1 && Math.hypot(p[memo.next].x - from.x, p[memo.next].z - from.z) < cfg.corner) memo.next += 1;
    const c = p[memo.next];
    let left = Math.hypot(c.x - from.x, c.z - from.z);
    for (let i = memo.next + 1; i < p.length; i += 1) left += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
    memo.left = left + memo.gap;
    memo.point = memo.point || { x: 0, y: 0, z: 0 };
    memo.point.x = c.x; memo.point.y = c.y; memo.point.z = c.z;
    return memo.point;
  }

  /** Path length (m) from a to b on the mesh, or null. For checks. */
  pathLength(a, b) {
    const r = this.query.computePath(a, b);
    if (!r.success || r.path.length < 2) return null;
    let l = 0;
    for (let i = 1; i < r.path.length; i += 1) l += Math.hypot(r.path[i].x - r.path[i - 1].x, r.path[i].z - r.path[i - 1].z);
    return l;
  }
}

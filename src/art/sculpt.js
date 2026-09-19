// One smooth body from many primitives.
//
// A creature's body was a pile of intersecting ellipsoids and tubes, which read as balloons
// pushed together (Cragmaw's head was two). Here the pieces' distance fields are blended with a
// smooth minimum, sampled on a grid and re-meshed with naive surface nets, so a head flows into
// its neck and a leg into its hip. Colour and skin weights come from the nearest original pieces,
// so belly/back painting, stripes and bone influence carry over. Pieces thinner than the grid
// (ears, speckles) are returned untouched for normal skinning.
import * as THREE from 'three/webgpu';
import { distanceFunction } from './sdf.js';

/** Polynomial smooth minimum. */
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

function boxDistance(box, x, y, z) {
  const dx = Math.max(box.min.x - x, 0, x - box.max.x);
  const dy = Math.max(box.min.y - y, 0, y - box.max.y);
  const dz = Math.max(box.min.z - z, 0, z - box.max.z);
  return Math.hypot(dx, dy, dz);
}

/**
 * @param {{geo: THREE.BufferGeometry, bones: string[], falloff: number}[]} entries body pieces
 *   whose geometry carries `userData.sdf` and a `color` attribute
 * @param {object} rig from defineSkeleton
 * @param {{cellsAcross:number, blendCells:number, minRadiusCells:number, margin:number, colorSoftness:number}} cfg
 * @returns {{geo: THREE.BufferGeometry|null, small: number[], stats: object}}
 */
export function sculptBody(entries, rig, cfg) {
  const t0 = performance.now();
  const prims = entries.map((e) => {
    e.geo.computeBoundingBox();
    const box = e.geo.boundingBox.clone();
    const size = box.getSize(new THREE.Vector3());
    return { entry: e, dist: distanceFunction(e.geo.userData.sdf), box, thin: Math.min(size.x, size.y, size.z) / 2 };
  });

  const all = new THREE.Box3();
  for (const p of prims) all.union(p.box);
  const extent = Math.max(...all.getSize(new THREE.Vector3()).toArray());
  const cell = extent / cfg.cellsAcross;
  const small = [];
  const big = [];
  prims.forEach((p, i) => { if (p.thin < cfg.minRadiusCells * cell) small.push(i); else big.push(p); });
  if (!big.length) return { geo: null, small, stats: { ms: 0 } };

  const k = cfg.blendCells * cell;
  for (const p of big) p.searchBox = p.box.clone().expandByScalar(k);
  const bounds = new THREE.Box3();
  for (const p of big) bounds.union(p.box);
  bounds.expandByScalar(k + cfg.margin * cell);

  const field = (x, y, z) => {
    let d = Infinity;
    for (const p of big) {
      if (d !== Infinity && boxDistance(p.box, x, y, z) > d + k) continue;
      const v = p.dist(x, y, z);
      d = d === Infinity ? v : smin(d, v, k);
    }
    return d;
  };

  // Sample the field on the grid.
  const o = bounds.min;
  const nx = Math.ceil((bounds.max.x - o.x) / cell) + 1;
  const ny = Math.ceil((bounds.max.y - o.y) / cell) + 1;
  const nz = Math.ceil((bounds.max.z - o.z) / cell) + 1;
  const at = (i, j, l) => i + nx * (j + ny * l);
  const values = new Float32Array(nx * ny * nz);
  for (let l = 0; l < nz; l += 1) {
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) values[at(i, j, l)] = field(o.x + i * cell, o.y + j * cell, o.z + l * cell);
    }
  }

  // Surface nets: one vertex per cell the surface crosses, at the mean of its edge crossings.
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cellAt = (i, j, l) => i + (nx - 1) * (j + (ny - 1) * l);
  const positions = [];
  const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let l = 0; l < nz - 1; l += 1) {
    for (let j = 0; j < ny - 1; j += 1) {
      for (let i = 0; i < nx - 1; i += 1) {
        let inside = 0;
        for (let c = 0; c < 8; c += 1) {
          cv[c] = values[at(i + CORNERS[c][0], j + CORNERS[c][1], l + CORNERS[c][2])];
          if (cv[c] < 0) inside += 1;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0; let sy = 0; let sz = 0; let count = 0;
        for (const [a, b] of EDGES) {
          if ((cv[a] < 0) === (cv[b] < 0)) continue;
          const t = cv[a] / (cv[a] - cv[b]);
          sx += CORNERS[a][0] + (CORNERS[b][0] - CORNERS[a][0]) * t;
          sy += CORNERS[a][1] + (CORNERS[b][1] - CORNERS[a][1]) * t;
          sz += CORNERS[a][2] + (CORNERS[b][2] - CORNERS[a][2]) * t;
          count += 1;
        }
        cellVert[cellAt(i, j, l)] = positions.length / 3;
        positions.push(o.x + (i + sx / count) * cell, o.y + (j + sy / count) * cell, o.z + (l + sz / count) * cell);
      }
    }
  }

  // Faces: every grid edge the surface crosses joins the four cells around it. The axes run in
  // cyclic order (x: y,z / y: z,x / z: x,y) so every quad winds the same way.
  const indices = [];
  const axes = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]];
  const cellIndex = (i, j, l) => (i < 0 || j < 0 || l < 0 || i >= nx - 1 || j >= ny - 1 || l >= nz - 1 ? -1 : cellVert[cellAt(i, j, l)]);
  for (const [a, u, v] of axes) {
    for (let l = 0; l < nz; l += 1) {
      for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const i2 = i + a[0]; const j2 = j + a[1]; const l2 = l + a[2];
          if (i2 >= nx || j2 >= ny || l2 >= nz) continue;
          const v0 = values[at(i, j, l)];
          const v1 = values[at(i2, j2, l2)];
          if ((v0 < 0) === (v1 < 0)) continue;
          const c0 = cellIndex(i, j, l);
          const c1 = cellIndex(i - u[0], j - u[1], l - u[2]);
          const c2 = cellIndex(i - u[0] - v[0], j - u[1] - v[1], l - u[2] - v[2]);
          const c3 = cellIndex(i - v[0], j - v[1], l - v[2]);
          if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) continue;
          if (v0 < 0) indices.push(c0, c1, c2, c0, c2, c3);
          else indices.push(c0, c2, c1, c0, c3, c2);
        }
      }
    }
  }

  // Per vertex: normal from the field's gradient; colour and skin from the nearest pieces.
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const eps = cell * 0.5;
  const soft = k * cfg.colorSoftness;
  const p = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const segDist = (seg) => {
    ab.subVectors(seg.tail, seg.head);
    const t = THREE.MathUtils.clamp(tmp.subVectors(p, seg.head).dot(ab) / (ab.lengthSq() || 1), 0, 1);
    return p.distanceTo(tmp.copy(seg.head).addScaledVector(ab, t));
  };
  const nearestColor = (prim, out) => {
    const pos = prim.entry.geo.attributes.position;
    const col = prim.entry.geo.attributes.color;
    let best = Infinity; let bi = 0;
    for (let q = 0; q < pos.count; q += 1) {
      const dx = pos.getX(q) - p.x; const dy = pos.getY(q) - p.y; const dz = pos.getZ(q) - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) { best = d2; bi = q; }
    }
    out[0] = col.getX(bi); out[1] = col.getY(bi); out[2] = col.getZ(bi);
  };
  const c3 = [0, 0, 0];

  for (let vI = 0; vI < count; vI += 1) {
    const x = positions[vI * 3]; const y = positions[vI * 3 + 1]; const z = positions[vI * 3 + 2];
    p.set(x, y, z);
    const gx = field(x + eps, y, z) - field(x - eps, y, z);
    const gy = field(x, y + eps, z) - field(x, y - eps, z);
    const gz = field(x, y, z + eps) - field(x, y, z - eps);
    const gl = Math.hypot(gx, gy, gz) || 1;
    normals[vI * 3] = gx / gl; normals[vI * 3 + 1] = gy / gl; normals[vI * 3 + 2] = gz / gl;

    let dMin = Infinity;
    const near = [];
    for (const prim of big) {
      if (boxDistance(prim.box, x, y, z) > dMin + k) continue;
      const d = prim.dist(x, y, z);
      near.push([prim, d]);
      if (d < dMin) dMin = d;
    }
    const cands = near.filter(([, d]) => d <= dMin + k).sort((a2, b2) => a2[1] - b2[1]).slice(0, 3);

    let r = 0; let g = 0; let b = 0; let wSum = 0;
    const boneSet = new Set();
    for (const [prim, d] of cands) {
      const w = Math.exp(-(d - dMin) / soft);
      nearestColor(prim, c3);
      r += c3[0] * w; g += c3[1] * w; b += c3[2] * w; wSum += w;
      for (const name of prim.entry.bones) boneSet.add(name);
    }
    colors[vI * 3] = r / wSum; colors[vI * 3 + 1] = g / wSum; colors[vI * 3 + 2] = b / wSum;

    const falloff = cands[0][0].entry.falloff;
    const scored = [...boneSet].map((name) => {
      const seg = rig.segments.get(name);
      return { index: seg.index, w: 1 / (Math.pow(segDist(seg), falloff) + 1e-6) };
    }).sort((a2, b2) => b2.w - a2.w).slice(0, 4);
    const sum = scored.reduce((acc, s) => acc + s.w, 0);
    scored.forEach((s, q) => { skinIndex[vI * 4 + q] = s.index; skinWeight[vI * 4 + q] = s.w / sum; });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(indices);
  return { geo, small, stats: { ms: Math.round(performance.now() - t0), vertices: count, triangles: indices.length / 3, grid: [nx, ny, nz], pieces: big.length } };
}

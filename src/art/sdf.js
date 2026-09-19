// Signed-distance descriptions of creature body primitives.
//
// Ellipsoids and tubes carry `userData.sdf` describing the shape they were built from. Every
// later translate / rotate / scale on the geometry goes through BufferGeometry.applyMatrix4,
// which is patched here to fold the same transform into the description, so the distance field
// always matches the mesh. src/art/sculpt.js blends these into one smooth body.
import * as THREE from 'three/webgpu';

const baseApply = THREE.BufferGeometry.prototype.applyMatrix4;
THREE.BufferGeometry.prototype.applyMatrix4 = function applyMatrix4Tracked(matrix) {
  const sdf = this.userData && this.userData.sdf;
  if (sdf) {
    const m = new THREE.Matrix4().fromArray(sdf.m).premultiply(matrix);
    this.userData = { ...this.userData, sdf: { ...sdf, m: m.toArray() } };
  }
  return baseApply.call(this, matrix);
};

const IDENTITY = new THREE.Matrix4().toArray();

export function tagEllipsoid(geo, centre, radii) {
  geo.userData = { ...geo.userData, sdf: { kind: 'ellipsoid', c: centre, r: radii, m: IDENTITY } };
  return geo;
}

/** `samples`: [{p: Vector3, r, b: Vector3 (binormal)}] along the tube's centre line. */
export function tagTube(geo, samples, flatten) {
  const n = samples.length;
  const pts = new Float32Array(n * 3);
  const bin = new Float32Array(n * 3);
  const rad = new Float32Array(n);
  samples.forEach(({ p, r, b }, i) => {
    pts[i * 3] = p.x; pts[i * 3 + 1] = p.y; pts[i * 3 + 2] = p.z;
    bin[i * 3] = b.x; bin[i * 3 + 1] = b.y; bin[i * 3 + 2] = b.z;
    rad[i] = r;
  });
  geo.userData = { ...geo.userData, sdf: { kind: 'tube', pts, bin, rad, flatten, m: IDENTITY } };
  return geo;
}

/**
 * Builds a distance function (x, y, z) => metres from a description, with its transform
 * inverted once. Distances are exact for spheres and round tubes and a close bound otherwise,
 * which is all smooth blending needs.
 */
export function distanceFunction(sdf) {
  const m = new THREE.Matrix4().fromArray(sdf.m);
  const inv = m.clone().invert().elements;
  const e = m.elements;
  const scale = Math.min(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
  const local = (x, y, z) => [
    inv[0] * x + inv[4] * y + inv[8] * z + inv[12],
    inv[1] * x + inv[5] * y + inv[9] * z + inv[13],
    inv[2] * x + inv[6] * y + inv[10] * z + inv[14],
  ];

  if (sdf.kind === 'ellipsoid') {
    const [cx, cy, cz] = sdf.c;
    const [rx, ry, rz] = sdf.r;
    const rMin = Math.min(rx, ry, rz);
    return (x, y, z) => {
      const [lx, ly, lz] = local(x, y, z);
      const k = Math.hypot((lx - cx) / rx, (ly - cy) / ry, (lz - cz) / rz);
      return (k - 1) * rMin * scale;
    };
  }

  const { pts, bin, rad, flatten } = sdf;
  const n = rad.length;
  return (x, y, z) => {
    const [px, py, pz] = local(x, y, z);
    let best = Infinity;
    for (let i = 0; i < n - 1; i += 1) {
      const ax = pts[i * 3]; const ay = pts[i * 3 + 1]; const az = pts[i * 3 + 2];
      const bx = pts[i * 3 + 3] - ax; const by = pts[i * 3 + 4] - ay; const bz = pts[i * 3 + 5] - az;
      const len2 = bx * bx + by * by + bz * bz || 1e-9;
      let t = ((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ox = px - (ax + bx * t); const oy = py - (ay + by * t); const oz = pz - (az + bz * t);
      const r = rad[i] + (rad[i + 1] - rad[i]) * t;
      let d;
      if (flatten === 1) {
        d = Math.hypot(ox, oy, oz) - r;
      } else {
        const Bx = bin[i * 3]; const By = bin[i * 3 + 1]; const Bz = bin[i * 3 + 2];
        const ob = ox * Bx + oy * By + oz * Bz;
        const nx = ox - Bx * ob; const ny = oy - By * ob; const nz = oz - Bz * ob;
        d = (Math.hypot(nx, ny, nz, ob / flatten) - r) * flatten;
      }
      if (d < best) best = d;
    }
    return best * scale;
  };
}

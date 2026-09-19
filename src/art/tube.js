// A smooth tube along a curve with a varying radius: serpent bodies, trunks, tails, whiskers
// and legs. Frames are parallel-transported, so the tube never twists at a bend.
import * as THREE from 'three/webgpu';
import { tagTube } from './sdf.js';

/**
 * @param {THREE.Vector3[]} points centre line, at least 2
 * @param {number[]|((t:number)=>number)} radius per point, or a function of t in [0, 1]
 * @param {{radial?:number, samples?:number, capStart?:boolean, capEnd?:boolean, flatten?:number}} opts
 *   samples - rings along the curve (points are Catmull-Rom interpolated)
 *   flatten - squash the cross-section vertically (1 = round)
 */
export function tube(points, radius, opts = {}) {
  const radial = opts.radial ?? 12;
  const samples = opts.samples ?? points.length * 4;
  const flatten = opts.flatten ?? 1;
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const radiusAt = typeof radius === 'function'
    ? radius
    : (t) => {
      const f = t * (radius.length - 1);
      const i = Math.min(radius.length - 2, Math.floor(f));
      return THREE.MathUtils.lerp(radius[i], radius[i + 1], f - i);
    };

  const frames = curve.computeFrenetFrames(samples, false);
  const positions = [];
  const normals = [];
  const ts = [];
  const indices = [];
  const centre = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let s = 0; s <= samples; s += 1) {
    const t = s / samples;
    curve.getPointAt(t, p);
    const r = Math.max(0.0005, radiusAt(t));
    const N = frames.normals[s];
    const B = frames.binormals[s];
    centre.push({ p: p.clone(), r, b: B.clone() });
    for (let k = 0; k < radial; k += 1) {
      const a = (k / radial) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a) * flatten;
      n.set(N.x * c + B.x * sn, N.y * c + B.y * sn, N.z * c + B.z * sn);
      positions.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      normals.push(...n.normalize().toArray());
      ts.push(t);
    }
  }
  for (let s = 0; s < samples; s += 1) {
    for (let k = 0; k < radial; k += 1) {
      const a = s * radial + k;
      const b = s * radial + ((k + 1) % radial);
      const c = (s + 1) * radial + k;
      const d = (s + 1) * radial + ((k + 1) % radial);
      indices.push(a, c, b, b, c, d);
    }
  }

  const cap = (ringStart, t, flip) => {
    const centre = positions.length / 3;
    curve.getPointAt(t, p);
    const tangent = curve.getTangentAt(t).multiplyScalar(flip ? 1 : -1);
    positions.push(p.x, p.y, p.z);
    normals.push(tangent.x, tangent.y, tangent.z);
    ts.push(t);
    for (let k = 0; k < radial; k += 1) {
      const a = ringStart + k;
      const b = ringStart + ((k + 1) % radial);
      if (flip) indices.push(centre, a, b); else indices.push(centre, b, a);
    }
  };
  if (opts.capStart !== false) cap(0, 0, false);
  if (opts.capEnd !== false) cap(samples * radial, 1, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('along', new THREE.Float32BufferAttribute(ts, 1));
  geo.setIndex(indices);
  return tagTube(geo, centre, flatten);
}

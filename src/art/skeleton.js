// Skeletons and smooth skinning for procedural characters and creatures.
//
// Geometry is authored in bind-pose world space. Each vertex is weighted to the bones whose
// segments it lies nearest (inverse-distance, top four), so a sleeve bends smoothly at the
// elbow and a cloak follows both legs - no hand-painted weights, no rigid hinges.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import render from '../../data/render.json';

/**
 * @typedef {{name:string, parent:(string|null), offset:number[], tail?:number[]}} BoneSpec
 * offset is local to the parent; tail is the segment end, local to this bone (defaults to the
 * first child's offset, or a short stub).
 */
export function defineSkeleton(specs) {
  const bones = new Map();
  const list = [];
  for (const spec of specs) {
    const bone = new THREE.Bone();
    bone.name = spec.name;
    bone.position.fromArray(spec.offset);
    if (spec.parent) bones.get(spec.parent).add(bone);
    bones.set(spec.name, bone);
    list.push(bone);
  }
  const root = list[0];
  root.updateMatrixWorld(true);

  // Segment for each bone, in bind-pose world space.
  const segments = new Map();
  for (const spec of specs) {
    const bone = bones.get(spec.name);
    const head = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
    let tailLocal = spec.tail;
    if (!tailLocal) {
      const child = specs.find((s) => s.parent === spec.name);
      tailLocal = child ? child.offset : [0, 0.05, 0];
    }
    const tail = new THREE.Vector3().fromArray(tailLocal).applyMatrix4(bone.matrixWorld);
    segments.set(spec.name, { head, tail, index: list.indexOf(bone) });
  }

  // three.js sizes the skinning shader's bone array by the bone count, so every distinct count
  // compiled its own shaders and pipelines. Unused slots are unweighted spare bones.
  const slots = Math.ceil(list.length / render.skinBoneSlots) * render.skinBoneSlots;
  const padded = [...list];
  while (padded.length < slots) padded.push(new THREE.Bone());

  return { root, bones, list, segments, skeleton: new THREE.Skeleton(padded) };
}

function distanceToSegment(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a);
  const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, a).dot(ab) / (ab.lengthSq() || 1), 0, 1);
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

/**
 * Adds skinIndex/skinWeight to a bind-pose geometry.
 * @param {string[]} boneNames the bones this piece may follow
 * @param {number} falloff larger = softer blend across joints
 */
export function skin(geo, rig, boneNames, falloff = 4) {
  const pos = geo.attributes.position;
  const idx = new Uint16Array(pos.count * 4);
  const wts = new Float32Array(pos.count * 4);
  const p = new THREE.Vector3();
  const segs = boneNames.map((n) => {
    const s = rig.segments.get(n);
    if (!s) throw new Error(`skin: unknown bone "${n}"`);
    return s;
  });
  for (let v = 0; v < pos.count; v += 1) {
    p.fromBufferAttribute(pos, v);
    const scored = segs.map((s) => ({ index: s.index, w: 1 / (Math.pow(distanceToSegment(p, s.head, s.tail), falloff) + 1e-6) }));
    scored.sort((a, b) => b.w - a.w);
    const top = scored.slice(0, 4);
    const sum = top.reduce((acc, s) => acc + s.w, 0);
    top.forEach((s, k) => { idx[v * 4 + k] = s.index; wts[v * 4 + k] = s.w / sum; });
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4));
  return geo;
}

/**
 * Normalises attributes so parts from different primitives merge, and makes every closed piece
 * wind outward with outward normals. Tubes and lathes came out inside-out, which is invisible
 * with double-sided lighting but made back-face outline hulls paint over the whole body.
 */
export function part(geo) {
  const g = geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (!g.index) {
    const count = g.attributes.position.count;
    g.setIndex(Array.from({ length: count }, (_, i) => i));
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  orientOutward(g);
  return g;
}

function orientOutward(g) {
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const idx = g.index.array;
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) c.x += pos.getX(i), c.y += pos.getY(i), c.z += pos.getZ(i);
  c.divideScalar(pos.count || 1);
  // Signed volume about the centroid: negative means the triangles wind inward.
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const d = new THREE.Vector3();
  let volume = 0;
  for (let t = 0; t < idx.length; t += 3) {
    a.fromBufferAttribute(pos, idx[t]).sub(c);
    b.fromBufferAttribute(pos, idx[t + 1]).sub(c);
    d.fromBufferAttribute(pos, idx[t + 2]).sub(c);
    volume += a.dot(b.cross(d));
  }
  if (volume < 0) {
    for (let t = 0; t < idx.length; t += 3) { const k = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = k; }
    g.index.needsUpdate = true;
  }
  // Normals: most should point away from the centroid.
  let facing = 0;
  for (let i = 0; i < pos.count; i += 1) {
    a.fromBufferAttribute(pos, i).sub(c);
    facing += a.x * nrm.getX(i) + a.y * nrm.getY(i) + a.z * nrm.getZ(i);
  }
  if (facing < 0) {
    for (let i = 0; i < nrm.count; i += 1) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
    nrm.needsUpdate = true;
  }
}

/** Merges skinned parts per material into SkinnedMeshes that share one skeleton. */
export function assemble(rig, piecesByMaterial, materials) {
  const group = new THREE.Group();
  group.add(rig.root);
  const meshes = {};
  for (const [name, pieces] of Object.entries(piecesByMaterial)) {
    if (!pieces.length) continue;
    const merged = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces, false);
    const mesh = new THREE.SkinnedMesh(merged, materials[name]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    mesh.bind(rig.skeleton);
    meshes[name] = mesh;
  }
  return { group, meshes };
}

// --- clip authoring ------------------------------------------------------------------------
const e = new THREE.Euler();
const q = new THREE.Quaternion();

/** keys: [[time, [x, y, z]], ...] as Euler angles in radians. */
export function rot(bone, keys) {
  const times = [];
  const values = [];
  for (const [t, [x, y, z]] of keys) {
    times.push(t);
    q.setFromEuler(e.set(x, y, z));
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, values);
}

/** keys: [[time, [x, y, z]], ...] as local positions. */
export function pos(bone, keys) {
  return new THREE.VectorKeyframeTrack(`${bone}.position`, keys.map((k) => k[0]), keys.flatMap((k) => k[1]));
}

export const clip = (name, duration, tracks) => new THREE.AnimationClip(name, duration, tracks);

/** A looping swing: value at t=0 and t=duration match, peak at the half. */
export function swing(bone, duration, axis, from, to, extra = [0, 0, 0]) {
  const v = (a) => { const out = [...extra]; out[axis] += a; return out; };
  return rot(bone, [[0, v(from)], [duration / 2, v(to)], [duration, v(from)]]);
}

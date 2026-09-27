// Thistlewisp: a dandelion seed-head that learned to float. A soft round core with a face,
// a halo of seed filaments, two leaf arms, and a stem trailing below.
import * as THREE from 'three/webgpu';
import {
  V, ellipsoid, solid, paint, addEyes, emptyPieces, adder, creatureMaterials, aim,
  defineSkeleton, assemble, rot, pos, clip, tube,
} from '../creatureKit.js';

export function puff(spec) {
  const S = spec.size;
  const P = spec.parts || {};
  const r = S.core;
  const hover = S.hover;
  const specs = [
    { name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] },
    { name: 'core', parent: 'root', offset: [0, hover, 0], tail: [0, r, 0] },
    { name: 'tuft', parent: 'core', offset: [0, r * 0.8, 0], tail: [0, r * 0.6, 0] },
    { name: 'armL', parent: 'core', offset: [r * 0.85, -r * 0.15, r * 0.1], tail: [r * 0.5, -r * 0.2, 0] },
    { name: 'armR', parent: 'core', offset: [-r * 0.85, -r * 0.15, r * 0.1], tail: [-r * 0.5, -r * 0.2, 0] },
    { name: 'stem0', parent: 'core', offset: [0, -r * 0.9, 0] },
    { name: 'stem1', parent: 'stem0', offset: [0, -hover * 0.35, -0.02], tail: [0, -hover * 0.3, -0.03] },
  ];
  const rig = defineSkeleton(specs);
  const W = (n) => new THREE.Vector3().setFromMatrixPosition(rig.bones.get(n).matrixWorld);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);
  const c = W('core');

  add('body', paint(ellipsoid(r, r * 0.95, r, c.x, c.y, c.z, 20), spec.colors, { backAmount: 0.2 }), ['core'], 8);
  addEyes(add, c.clone().add(V(0, r * 0.1, r * 0.78)), r * 0.22 * (S.eyeSize || 1), r * 0.36, ['core']);

  // Seed filaments on a Fibonacci sphere (upper part), each with a tiny parachute tip.
  const count = P.filaments ?? 60;   // 0: a hand-built body carries its own
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i / (count - 1)) * 1.55;          // from the top down to just below the equator
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * golden;
    const dir = V(Math.cos(a) * rad, y, Math.sin(a) * rad);
    if (dir.z > 0.55 && Math.abs(dir.y) < 0.5) continue;   // keep the face clear
    const len = S.filamentLength * (0.85 + (i % 5) * 0.06);
    const start = c.clone().addScaledVector(dir, r * 0.85);
    const stalk = new THREE.CylinderGeometry(0.0035, 0.005, len, 4);
    stalk.translate(0, len / 2, 0);
    aim(stalk, dir, start);
    const bones = dir.y > 0.4 ? ['tuft', 'core'] : ['core'];
    add('accent', solid(stalk, spec.colors.belly), bones, 6);
    const tipAt = start.clone().addScaledVector(dir, len);
    const tip = new THREE.ConeGeometry(len * 0.28, len * 0.14, 7, 1, true);
    tip.rotateX(Math.PI);
    aim(tip, dir, tipAt);
    add('accent', solid(tip, spec.colors.body), bones, 6);
  }

  // Leaf arms and the trailing stem.
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const at = W(`arm${side}`).add(V(s * r * 0.28, -r * 0.1, 0));
    const leaf = ellipsoid(r * 0.32, r * 0.08, r * 0.18, 0, 0, 0, 12);
    leaf.rotateZ(-s * 0.5);
    leaf.translate(at.x, at.y, at.z);
    add('body', solid(leaf, spec.colors.leaf), [`arm${side}`], 8);
  }
  const stemPts = [c.clone().add(V(0, -r * 0.7, 0)), W('stem0'), W('stem1'), W('stem1').add(V(0, -hover * 0.3, -0.03))];
  add('body', solid(tube(stemPts, [r * 0.12, r * 0.1, r * 0.08, r * 0.05], { radial: 8, samples: 12 }), spec.colors.leaf), ['core', 'stem0', 'stem1'], 4);

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  const spin = (d) => [0, 0.25, 0.5, 0.75, 1].map((k) => [k * d, [0, k * Math.PI * 2, 0]]);
  const clips = [
    clip('idle', 2.6, [
      pos('core', [[0, [0, hover, 0]], [1.3, [0, hover + 0.07, 0]], [2.6, [0, hover, 0]]]),
      rot('core', [[0, [0, 0.3, 0.05]], [1.3, [0, -0.3, -0.05]], [2.6, [0, 0.3, 0.05]]]),
    ]),
    clip('walk', 1.2, [
      pos('core', [[0, [0, hover, 0]], [0.6, [0, hover + 0.1, 0]], [1.2, [0, hover, 0]]]),
      rot('core', [[0, [0.3, 0, 0.08]], [0.6, [0.25, 0, -0.08]], [1.2, [0.3, 0, 0.08]]]),
    ]),
    clip('attack', 0.6, [
      rot('core', spin(0.6)),
      pos('core', [[0, [0, hover, 0]], [0.3, [0, hover + 0.08, 0.35]], [0.6, [0, hover, 0]]]),
    ]),
    clip('hit', 0.45, [
      pos('core', [[0, [0, hover, 0]], [0.12, [0, hover + 0.12, -0.2]], [0.45, [0, hover, 0]]]),
      rot('core', [[0, [0, 0, 0]], [0.12, [-0.6, 0.3, 0.4]], [0.45, [0, 0, 0]]]),
    ]),
    clip('faint', 1.3, [
      pos('core', [[0, [0, hover, 0]], [1.3, [0, r * 0.95, 0]]]),
      rot('core', [[0, [0, 0, 0]], [1.3, [0.4, 0.6, 0.9]]]),
    ]),
  ];

  const tuft = rig.bones.get('tuft');
  const arms = [rig.bones.get('armL'), rig.bones.get('armR')];
  const stem = [rig.bones.get('stem0'), rig.bones.get('stem1')];
  return {
    group, clips, bones: rig.bones, mats,
    height: hover + r + S.filamentLength,
    secondary(t, speed) {
      tuft.rotation.set(Math.sin(t * 2.1) * 0.12, 0, Math.sin(t * 1.6) * 0.12);
      arms.forEach((a, i) => { a.rotation.set(0, 0, (i ? -1 : 1) * (Math.sin(t * 5 + i) * 0.35 + 0.1)); });
      stem.forEach((s, i) => { s.rotation.set(-0.2 - speed * 0.08 + Math.sin(t * 1.8 + i) * 0.1, 0, Math.sin(t * 1.3 + i) * 0.15); });
    },
  };
}

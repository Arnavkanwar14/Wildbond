// Glowcap: a shy mushroom spirit that only comes out at night. A bulbous stem with a face, a
// wide cap dotted with slowly pulsing lights, stubby feet, and nub arms.
import * as THREE from 'three/webgpu';
import {
  V, ellipsoid, solid, paint, addEyes, emptyPieces, adder, creatureMaterials,
  defineSkeleton, assemble, rot, pos, clip,
} from '../creatureKit.js';

export function mushroom(spec) {
  const S = spec.size;
  const P = spec.parts || {};
  const stemH = S.stemHeight;
  const capR = S.capRadius;
  const stemR = capR * 0.46;
  const specs = [
    { name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] },
    { name: 'hips', parent: 'root', offset: [0, 0.06, 0] },
    { name: 'stem', parent: 'hips', offset: [0, 0.02, 0], tail: [0, stemH, 0] },
    { name: 'cap', parent: 'stem', offset: [0, stemH, 0], tail: [0, capR * 0.6, 0] },
    { name: 'armL', parent: 'stem', offset: [stemR * 0.95, stemH * 0.45, 0], tail: [stemR * 0.5, -stemH * 0.1, 0] },
    { name: 'armR', parent: 'stem', offset: [-stemR * 0.95, stemH * 0.45, 0], tail: [-stemR * 0.5, -stemH * 0.1, 0] },
    { name: 'legL', parent: 'hips', offset: [stemR * 0.45, 0, 0], tail: [0, -0.06, 0.02] },
    { name: 'legR', parent: 'hips', offset: [-stemR * 0.45, 0, 0], tail: [0, -0.06, 0.02] },
  ];
  const rig = defineSkeleton(specs);
  const W = (n) => new THREE.Vector3().setFromMatrixPosition(rig.bones.get(n).matrixWorld);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);

  // Stem: a bulb at the base narrowing under the cap.
  const base = W('stem');
  const stemProfile = [[0.001, 0], [stemR * 1.05, stemH * 0.08], [stemR * 1.12, stemH * 0.35], [stemR * 0.92, stemH * 0.75], [stemR * 0.72, stemH], [0.001, stemH * 1.02]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const stem = new THREE.LatheGeometry(stemProfile, 22);
  stem.translate(base.x, base.y, base.z);
  add('body', paint(stem, spec.colors, { backAmount: 0.15 }), ['stem', 'hips', 'cap'], 4);
  addEyes(add, base.clone().add(V(0, stemH * 0.55, stemR * 0.95)), stemR * 0.34 * (S.eyeSize || 1), stemR * 0.42, ['stem']);

  // Cap: a dome with a rolled lip, then the gills underneath.
  const capC = W('cap');
  const capProfile = [[0.001, capR * 0.62], [capR * 0.45, capR * 0.55], [capR * 0.82, capR * 0.32], [capR * 1.0, capR * 0.05], [capR * 0.96, -capR * 0.04], [capR * 0.7, -capR * 0.02], [0.001, capR * 0.02]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const cap = new THREE.LatheGeometry(capProfile, 30);
  cap.translate(capC.x, capC.y, capC.z);
  add('body', paint(cap, { body: spec.colors.cap, belly: spec.colors.gill, back: spec.colors.capTop }, { backAmount: 0.5 }), ['cap'], 8);

  // Glowing spots, spread over the dome.
  const spots = P.spots ?? 9;   // 0: a hand-built cap paints its own
  for (let i = 0; i < spots; i += 1) {
    const a = i * 2.39996;
    const t = 0.25 + (i / spots) * 0.6;
    const rr = capR * (0.2 + t * 0.7);
    const y = capR * 0.62 * (1 - t * t) + capR * 0.02;
    const p = capC.clone().add(V(Math.cos(a) * rr, y, Math.sin(a) * rr));
    const dot = ellipsoid(capR * 0.1, capR * 0.035, capR * 0.1, 0, 0, 0, 10);
    dot.lookAt(V(Math.cos(a) * rr, y + capR * 0.4, Math.sin(a) * rr));
    dot.translate(p.x, p.y, p.z);
    add('accent', solid(dot, spec.colors.accent), ['cap'], 8);
  }

  // Feet and nub arms.
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const f = W(`leg${side}`);
    add('body', paint(ellipsoid(stemR * 0.38, stemR * 0.24, stemR * 0.5, f.x, 0.035, f.z + stemR * 0.15, 12), spec.colors, { backAmount: 0.4 }), [`leg${side}`], 8);
    const a = W(`arm${side}`);
    add('body', paint(ellipsoid(stemR * 0.22, stemR * 0.34, stemR * 0.22, a.x + s * stemR * 0.12, a.y - stemR * 0.1, a.z, 10), spec.colors, { backAmount: 0.2 }), [`arm${side}`], 8);
  }

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  const clips = [
    clip('idle', 2.8, [
      rot('cap', [[0, [0.04, 0, 0.05]], [1.4, [-0.03, 0.2, -0.05]], [2.8, [0.04, 0, 0.05]]]),
      pos('hips', [[0, [0, 0.06, 0]], [1.4, [0, 0.05, 0]], [2.8, [0, 0.06, 0]]]),
    ]),
    clip('walk', 0.7, [
      rot('root', [[0, [0, 0, 0.12]], [0.35, [0, 0, -0.12]], [0.7, [0, 0, 0.12]]]),
      pos('hips', [[0, [0, 0.06, 0]], [0.175, [0, 0.1, 0]], [0.35, [0, 0.06, 0]], [0.525, [0, 0.1, 0]], [0.7, [0, 0.06, 0]]]),
      rot('legL', [[0, [-0.5, 0, 0]], [0.35, [0.5, 0, 0]], [0.7, [-0.5, 0, 0]]]),
      rot('legR', [[0, [0.5, 0, 0]], [0.35, [-0.5, 0, 0]], [0.7, [0.5, 0, 0]]]),
      rot('cap', [[0, [0, 0, -0.08]], [0.35, [0, 0, 0.08]], [0.7, [0, 0, -0.08]]]),
    ]),
    clip('attack', 0.65, [
      rot('stem', [[0, [0, 0, 0]], [0.25, [-0.4, 0, 0]], [0.4, [0.55, 0, 0]], [0.65, [0, 0, 0]]]),
      pos('root', [[0, [0, 0, 0]], [0.4, [0, 0, 0.2]], [0.65, [0, 0, 0]]]),
    ]),
    clip('hit', 0.45, [
      rot('stem', [[0, [0, 0, 0]], [0.12, [-0.5, 0, 0.3]], [0.45, [0, 0, 0]]]),
      rot('cap', [[0, [0, 0, 0]], [0.12, [0.3, 0, -0.4]], [0.45, [0, 0, 0]]]),
    ]),
    clip('faint', 1.0, [
      rot('root', [[0, [0, 0, 0]], [1.0, [-1.45, 0, 0.2]]]),
      pos('root', [[0, [0, 0, 0]], [1.0, [0, capR * 0.6, 0]]]),
    ]),
  ];

  const arms = [rig.bones.get('armL'), rig.bones.get('armR')];
  return {
    group, clips, bones: rig.bones, mats,
    height: 0.08 + stemH + capR * 0.62,
    secondary(t, speed) {
      arms.forEach((a, i) => { a.rotation.set(Math.sin(t * 2 + i) * 0.2, 0, (i ? -1 : 1) * (0.15 + Math.sin(t * 3 + i) * 0.1 + speed * 0.05)); });
    },
  };
}

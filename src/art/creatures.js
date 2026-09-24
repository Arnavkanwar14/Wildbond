// Creatures, built from body plans. A plan turns a species' proportions and parts into a
// smooth-skinned rig with its own clips, and returns a `secondary` updater for the parts that
// should react rather than loop: whiskers, ears, trunks, tails, a dangling chain link.
//
// Every creature faces +Z in bind pose and stands (or floats) with its lowest point at y = 0.
import * as THREE from 'three/webgpu';
import data from '../../data/creatures.json';
import wildData from '../../data/creatures-wild.json';
import { moth } from './plans/moth.js';
import { puff } from './plans/puff.js';
import { mushroom } from './plans/mushroom.js';
import { lowbody } from './plans/lowbody.js';
import {
  V, ellipsoid, solid, paint, addEyes, emptyPieces, adder, creatureMaterials,
  defineSkeleton, assemble, rot, pos, clip, tube, aim,
} from './creatureKit.js';
import { mulberry32 } from '../world/noise.js';
import { addOutlines } from '../render/stylized.js';
import motion from '../../data/motion.json';

// --- serpent ---------------------------------------------------------------------------------

function serpent(spec) {
  const { length, girth, float: hover, headSize } = spec.size;
  const segs = 8;
  const specs = [{ name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] }];
  // Spine from the tail (-Z) to the neck (+Z), with a gentle rise toward the head.
  const spinePts = [];
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    spinePts.push(V(Math.sin(t * Math.PI * 1.4) * 0.05, hover * (0.3 + 0.7 * Math.pow(t, 1.4)) + t * t * t * 0.1, -length * 0.62 + t * length * 0.8));
  }
  let prev = V(0, 0, 0);
  spinePts.forEach((p, i) => {
    specs.push({ name: `s${i}`, parent: i === 0 ? 'root' : `s${i - 1}`, offset: p.clone().sub(prev).toArray() });
    prev = p;
  });
  const headPos = V(0, hover + 0.2, length * 0.26);
  specs.push({ name: 'head', parent: `s${segs}`, offset: headPos.clone().sub(prev).toArray(), tail: [0, 0, headSize * 1.6] });
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    specs.push({ name: `w${side}0`, parent: 'head', offset: [s * headSize * 0.55, -headSize * 0.25, headSize * 1.1] });
    specs.push({ name: `w${side}1`, parent: `w${side}0`, offset: [s * 0.1, -0.02, -0.08] });
    specs.push({ name: `w${side}2`, parent: `w${side}1`, offset: [s * 0.12, -0.04, -0.14], tail: [s * 0.1, -0.05, -0.16] });
  }
  const rig = defineSkeleton(specs);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);
  const spineNames = Array.from({ length: segs + 1 }, (_, i) => `s${i}`);

  // Body: thin tail, full middle, narrowing neck that swells into the head.
  const bodyPts = [...spinePts, headPos.clone().add(V(0, -0.02, -headSize * 0.4))];
  const radius = (t) => girth * (0.05 + 0.95 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.6) * (1 - 0.35 * THREE.MathUtils.smoothstep(t, 0.75, 1)));
  add('body', paint(tube(bodyPts, radius, { radial: 14, samples: 48, flatten: 0.86 }), spec.colors, { stripes: spec.parts.stripes }), [...spineNames, 'head'], 3);

  // Head: skull, snout, horn nubs, eyes.
  add('body', paint(ellipsoid(headSize * 0.9, headSize * 0.72, headSize * 1.05, headPos.x, headPos.y, headPos.z), spec.colors), ['head'], 8);
  add('body', paint(ellipsoid(headSize * 0.55, headSize * 0.42, headSize * 0.7, headPos.x, headPos.y - headSize * 0.18, headPos.z + headSize * 0.85), spec.colors), ['head'], 8);
  if (spec.parts.hornNubs) {
    for (const s of [-1, 1]) {
      const horn = new THREE.ConeGeometry(headSize * 0.16, headSize * 0.6, 8);
      horn.rotateX(-0.9);
      horn.translate(headPos.x + s * headSize * 0.45, headPos.y + headSize * 0.62, headPos.z - headSize * 0.35);
      add('accent', solid(horn, spec.colors.accent), ['head'], 8);
    }
  }
  addEyes(add, headPos.clone().add(V(0, headSize * 0.22, headSize * 0.58)), headSize * 0.24 * (spec.size.eyeSize || 1), headSize * 0.55, ['head']);

  // The carried feature: absurdly long whiskers, curling back along the body.
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    // From the side of the snout, below the eyes: out and down first, then trailing back. They
    // started level with the eyes and read as a rod through the face from the front.
    const base = headPos.clone().add(V(s * headSize * 0.42, -headSize * 0.42, headSize * 1.2));
    const len = spec.parts.whiskers;
    const pts = [base, base.clone().add(V(s * len * 0.22, -len * 0.12, -len * 0.05)), base.clone().add(V(s * len * 0.42, -len * 0.2, -len * 0.4)), base.clone().add(V(s * len * 0.55, -len * 0.14, -len * 0.9))];
    add('accent', solid(tube(pts, [0.008, 0.007, 0.005, 0.0015], { radial: 6, samples: 18 }), spec.colors.accent), [`w${side}0`, `w${side}1`, `w${side}2`], 4);
  }

  // Back fins: a row of small blade-shaped sails along the spine.
  for (let i = 0; i < spec.parts.backFins; i += 1) {
    const t = 0.25 + (i / Math.max(1, spec.parts.backFins - 1)) * 0.5;
    const p = spinePts[Math.round(t * segs)];
    const fin = new THREE.ConeGeometry(girth * 0.35, girth * 1.1 * (1 - Math.abs(t - 0.5)), 4);
    fin.scale(0.35, 1, 1);
    fin.translate(p.x, p.y + girth * 0.85, p.z);
    add('accent', solid(fin, spec.colors.back), [`s${Math.round(t * segs)}`], 8);
  }

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  // Clips: a lateral wave runs head-ward along the spine. Bones are chained, so each bone
  // rotates by the CHANGE in heading from its parent; rotating every bone by the heading itself
  // accumulates down the chain and curled the whole body a radian sideways.
  const KEYS = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const wave = (name, d, amp, bob) => {
    const heading = (k, i) => Math.sin(k * Math.PI * 2 - i * 0.75) * amp * (0.35 + 0.65 * (i / segs));
    return clip(name, d, [
      pos('root', [[0, [0, 0, 0]], [d / 2, [0, bob, 0]], [d, [0, 0, 0]]]),
      ...spineNames.map((n, i) => rot(n, KEYS.map((k) => [k * d, [0, i === 0 ? heading(k, 0) : heading(k, i) - heading(k, i - 1), 0]]))),
      // The head counter-steers, so it keeps looking where the creature is going.
      rot('head', KEYS.map((k) => [k * d, [0.05 * Math.sin(k * Math.PI * 2), -heading(k, segs), 0]])),
    ]);
  };
  const clips = [
    wave('idle', 2.6, 0.22, 0.035),
    wave('walk', 1.0, 0.42, 0.05),
    clip('attack', 0.7, [
      ...spineNames.map((n, i) => rot(n, [[0, [0, 0, 0]], [0.28, [-0.05 * (i / segs), 0, 0]], [0.42, [0.03, 0, 0]], [0.7, [0, 0, 0]]])),
      pos('root', [[0, [0, 0, 0]], [0.28, [0, 0.04, -0.18]], [0.42, [0, 0, 0.32]], [0.7, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.28, [-0.5, 0, 0]], [0.42, [0.35, 0, 0]], [0.7, [0, 0, 0]]]),
    ]),
    clip('hit', 0.45, [
      pos('root', [[0, [0, 0, 0]], [0.12, [0, 0.03, -0.16]], [0.45, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.12, [-0.6, 0.3, 0]], [0.45, [0, 0, 0]]]),
    ]),
    clip('faint', 1.1, [
      pos('root', [[0, [0, 0, 0]], [1.1, [0, -hover + 0.02, 0]]]),
      rot('head', [[0, [0, 0, 0]], [1.1, [0.5, 0.4, 0.6]]]),
      ...spineNames.map((n, i) => rot(n, [[0, [0, 0, 0]], [1.1, [0, (i % 2 ? 1 : -1) * 0.12, 0]]])),
    ]),
  ];

  const wL = [0, 1, 2].map((i) => rig.bones.get(`wL${i}`));
  const wR = [0, 1, 2].map((i) => rig.bones.get(`wR${i}`));
  return {
    group, clips, bones: rig.bones, mats,
    height: hover + headSize * 2.2,
    secondary(time, speed) {
      wL.forEach((b, i) => { b.rotation.set(Math.sin(time * 2.3 + i) * 0.12, Math.sin(time * 1.7 + i * 0.8) * 0.18 - speed * 0.06 * i, 0); });
      wR.forEach((b, i) => { b.rotation.set(Math.sin(time * 2.1 + i + 1) * 0.12, -Math.sin(time * 1.9 + i * 0.8) * 0.18 + speed * 0.06 * i, 0); });
    },
  };
}

// --- quadruped ------------------------------------------------------------------------------

function quadruped(spec) {
  const S = spec.size;
  const P = spec.parts;
  const H = S.hip + S.leg * 0.02;
  const halfL = S.length / 2;
  const legX = S.girth * 0.62;
  const paw = S.paw * (P.bigPaws || 1);

  const specs = [
    { name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] },
    { name: 'hips', parent: 'root', offset: [0, H, -halfL * 0.55] },
    { name: 'spine', parent: 'hips', offset: [0, 0.02, halfL * 0.55] },
    { name: 'chest', parent: 'spine', offset: [0, 0.03, halfL * 0.6] },
    { name: 'neck', parent: 'chest', offset: [0, S.girth * 0.55, halfL * 0.25] },
    { name: 'head', parent: 'neck', offset: [0, S.neck, S.neck * 0.45], tail: [0, 0, S.headSize * 1.3] },
    { name: 'tail0', parent: 'hips', offset: [0, S.girth * 0.35, -S.girth * 0.7] },
    { name: 'tail1', parent: 'tail0', offset: [0, S.tail * 0.15, -S.tail * 0.5], tail: [0, S.tail * 0.2, -S.tail * 0.5] },
    { name: 'earL', parent: 'head', offset: [S.headSize * 0.6, S.headSize * 0.55, -S.headSize * 0.15], tail: [S.ear * 0.4, S.ear, 0] },
    { name: 'earR', parent: 'head', offset: [-S.headSize * 0.6, S.headSize * 0.55, -S.headSize * 0.15], tail: [-S.ear * 0.4, S.ear, 0] },
  ];
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    specs.push({ name: `shoulder${side}`, parent: 'chest', offset: [s * legX, -S.girth * 0.25, 0] });
    specs.push({ name: `fore${side}`, parent: `shoulder${side}`, offset: [0, -(H - S.girth * 0.25) * 0.5, 0.01] });
    specs.push({ name: `paw${side}`, parent: `fore${side}`, offset: [0, -(H - S.girth * 0.25) * 0.5 + paw * 0.5, 0], tail: [0, -paw * 0.3, paw * 0.9] });
    specs.push({ name: `thigh${side}`, parent: 'hips', offset: [s * legX, -S.girth * 0.2, 0] });
    specs.push({ name: `hock${side}`, parent: `thigh${side}`, offset: [0, -(H - S.girth * 0.2) * 0.52, -0.03] });
    specs.push({ name: `foot${side}`, parent: `hock${side}`, offset: [0, -(H - S.girth * 0.2) * 0.48 + paw * 0.5, 0.03], tail: [0, -paw * 0.3, paw * 0.9] });
  }
  if (P.trunk) {
    specs.push({ name: 'trunk0', parent: 'head', offset: [0, -S.headSize * 0.25, S.headSize * 0.95] });
    specs.push({ name: 'trunk1', parent: 'trunk0', offset: [0, -P.trunk * 0.3, P.trunk * 0.35] });
    specs.push({ name: 'trunk2', parent: 'trunk1', offset: [0, -P.trunk * 0.25, P.trunk * 0.3], tail: [0, -P.trunk * 0.1, P.trunk * 0.25] });
  }
  const rig = defineSkeleton(specs);
  const W = (n) => new THREE.Vector3().setFromMatrixPosition(rig.bones.get(n).matrixWorld);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);

  // Body: a barrel from rump to chest, then the neck.
  const rump = W('hips').add(V(0, 0.01, -S.girth * 0.55));
  const bodyPts = [rump, W('hips'), W('spine'), W('chest'), W('chest').add(V(0, S.girth * 0.35, S.girth * 0.45)), W('neck').add(V(0, S.neck * 0.45, S.neck * 0.25))];
  add('body', paint(tube(bodyPts, [S.girth * 0.55, S.girth * 0.95, S.girth, S.girth * 1.02, S.girth * 0.75, S.girth * 0.55], { radial: 18, samples: 30, flatten: 0.95 }), spec.colors),
    ['hips', 'spine', 'chest', 'neck'], 3);

  if (P.hump) {
    const c = W('spine').lerp(W('chest'), 0.6).add(V(0, S.girth * 0.72, -S.girth * 0.1));
    add('body', paint(ellipsoid(S.girth * 0.8, P.hump, S.girth * 1.0, c.x, c.y, c.z), { ...spec.colors, body: spec.colors.back, belly: spec.colors.body }), ['chest', 'spine'], 4);
  }

  // Head and muzzle; big eyes are what make a base form read as a baby.
  const h = W('head').add(V(0, 0, S.headSize * 0.35));
  add('body', paint(ellipsoid(S.headSize * 0.95, S.headSize * 0.85, S.headSize, h.x, h.y, h.z), spec.colors), ['head', 'neck'], 6);
  add('body', paint(ellipsoid(S.headSize * 0.55, S.headSize * 0.45, S.headSize * 0.62, h.x, h.y - S.headSize * 0.28, h.z + S.headSize * 0.72), { ...spec.colors, body: spec.colors.belly }), ['head'], 8);
  addEyes(add, h.clone().add(V(0, S.headSize * 0.14, S.headSize * 0.68)), S.headSize * 0.22 * (S.eyeSize || 1), S.headSize * 0.46, ['head']);

  // Ears: leaves that flop (calf) or points that stand (cub).
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const base = W(`ear${side}`);
    const ear = P.pointedEars ? new THREE.ConeGeometry(S.ear * 0.42, S.ear, 10) : ellipsoid(S.ear * 0.55, S.ear * 0.75, S.ear * 0.14, 0, 0, 0, 12);
    if (P.pointedEars) ear.translate(0, S.ear * 0.5, 0);
    ear.rotateZ(-s * (P.pointedEars ? 0.35 : 1.85));
    ear.translate(base.x + (P.pointedEars ? 0 : s * S.ear * 0.35), base.y, base.z);
    add('body', paint(ear, { ...spec.colors, belly: spec.colors.back }), [`ear${side}`], 8);
  }

  // Legs, with oversized paws where the design calls for them.
  for (const side of ['L', 'R']) {
    const lg = S.legGirth || S.girth * 0.37;
    for (const [top, mid, low, r0] of [[`shoulder${side}`, `fore${side}`, `paw${side}`, lg * 0.92], [`thigh${side}`, `hock${side}`, `foot${side}`, lg * 1.08]]) {
      const pts = [W(top).add(V(0, S.girth * 0.45, 0)), W(top), W(mid), W(low)];
      add('body', paint(tube(pts, [r0 * 1.15, r0, r0 * 0.72, r0 * 0.62], { radial: 12, samples: 16 }), spec.colors, { backAmount: 0.2 }), [top, mid, low, 'chest', 'hips'], 4);
      const p = W(low);
      add('body', paint(ellipsoid(paw * 0.64, paw * 0.56, paw * 0.86, p.x, paw * 0.5, p.z + paw * 0.2, 14), { ...spec.colors, body: spec.colors.back }, { backAmount: 0.3 }), [low], 8);
    }
  }

  // Tail.
  const tailPts = [W('tail0').add(V(0, 0, S.girth * 0.3)), W('tail0'), W('tail1'), W('tail1').add(V(0, S.tail * 0.2, -S.tail * 0.5))];
  const bushy = spec.type === 'wind';
  add('body', paint(tube(tailPts, bushy ? [0.03, 0.05, 0.07, 0.01] : [0.025, 0.02, 0.014, 0.004], { radial: 10, samples: 14 }), spec.colors), ['tail0', 'tail1', 'hips'], 4);

  // Calf details: trunk and tusk nubs - the carried feature that grows into cliff faces.
  if (P.trunk) {
    const t0 = W('trunk0');
    const pts = [t0.clone().add(V(0, 0.02, -0.03)), t0, W('trunk1'), W('trunk2'), W('trunk2').add(V(0, -P.trunk * 0.08, P.trunk * 0.22))];
    add('body', paint(tube(pts, [S.headSize * 0.36, S.headSize * 0.3, S.headSize * 0.24, S.headSize * 0.2, S.headSize * 0.17], { radial: 12, samples: 18 }), { ...spec.colors, body: spec.colors.belly }), ['trunk0', 'trunk1', 'trunk2', 'head'], 4);
  }
  if (P.tusks) {
    for (const s of [-1, 1]) {
      const base = h.clone().add(V(s * S.headSize * 0.32, -S.headSize * 0.42, S.headSize * 0.78));
      const pts = [base, base.clone().add(V(s * P.tusks * 0.3, -P.tusks * 0.35, P.tusks * 0.6)), base.clone().add(V(s * P.tusks * 0.45, P.tusks * 0.05, P.tusks * 1.0))];
      add('accent', solid(tube(pts, [0.018, 0.012, 0.003], { radial: 8, samples: 8 }), spec.colors.accent), ['head'], 8);
    }
  }

  // Cub details: the broken collar with its one dangling link, and wind flecks down the spine.
  let link = null;
  if (P.collar) {
    const n = W('neck').add(V(0, S.neck * 0.3, S.neck * 0.2));
    const collar = new THREE.TorusGeometry(S.girth * 0.62, 0.014, 8, 26, Math.PI * 1.75);
    collar.rotateX(Math.PI / 2 - 0.5);
    collar.rotateY(0.4);
    collar.translate(n.x, n.y, n.z);
    add('accent', solid(collar, '#4a3a2e'), ['neck', 'chest'], 6);
    specs.push();
    link = { centre: n.clone().add(V(0, -S.girth * 0.62, S.girth * 0.2)) };
    const ring = new THREE.TorusGeometry(0.028, 0.009, 6, 14);
    ring.translate(link.centre.x, link.centre.y, link.centre.z);
    add('accent', solid(ring, '#8d8a84'), ['neck'], 8);
  }
  if (P.windFlecks) {
    for (let i = 0; i < P.windFlecks; i += 1) {
      const t = i / (P.windFlecks - 1);
      const p = W('hips').lerp(W('neck'), t).add(V(0, S.girth * 0.95, 0));
      const fleck = new THREE.ConeGeometry(0.018, 0.07 * (1 - Math.abs(t - 0.5)), 4);
      fleck.rotateX(-0.6);
      fleck.translate(p.x, p.y, p.z);
      add('accent', solid(fleck, spec.colors.accent), [t < 0.5 ? 'spine' : 'chest'], 6);
    }
  }

  // Signature parts (POLISH-PLAN P5): what makes an evolved form a new silhouette, not a recolour.
  if (P.mane) {
    // A ruff of swept-back spikes around the neck and shoulders.
    for (let i = 0; i < P.mane; i += 1) {
      const a = (i / P.mane) * Math.PI * 2;
      const n = W('neck').lerp(W('chest'), 0.35);
      const r = S.girth * 0.85;
      const p = n.clone().add(V(Math.cos(a) * r, Math.sin(a) * r * 0.8 + S.girth * 0.25, -S.girth * 0.1));
      const dir = V(Math.cos(a) * 1.1, Math.sin(a) * 0.8 + 0.6, -0.8).normalize();
      const spike = aim(new THREE.ConeGeometry(S.girth * 0.5, S.girth * (2.3 + 0.6 * Math.sin(a * 3 + 1)), 6), dir, p);
      add('accent', solid(spike, i % 2 ? spec.colors.belly : spec.colors.rim), ['neck', 'chest'], 5);
    }
  }
  if (P.horns) {
    // Two horns that sweep back from the brow and curl up at the tips.
    for (const s of [-1, 1]) {
      const b = h.clone().add(V(s * S.headSize * 0.5, S.headSize * 0.55, -S.headSize * 0.1));
      const pts = [b, b.clone().add(V(s * P.horns * 0.25, P.horns * 0.45, -P.horns * 0.35)), b.clone().add(V(s * P.horns * 0.4, P.horns * 0.55, -P.horns * 0.9)), b.clone().add(V(s * P.horns * 0.45, P.horns * 0.95, -P.horns * 1.2))];
      add('accent', solid(tube(pts, [S.headSize * 0.16, S.headSize * 0.12, S.headSize * 0.07, 0.003], { radial: 10, samples: 16 }), spec.colors.accent), ['head'], 8);
    }
  }
  if (P.spikes) {
    // A row of blade spikes down the spine to the tail.
    for (let i = 0; i < P.spikes; i += 1) {
      const t = i / Math.max(1, P.spikes - 1);
      const p = W('chest').lerp(W('hips'), t).add(V(0, S.girth * 0.9, 0));
      const blade = new THREE.ConeGeometry(S.girth * 0.32, S.girth * (1.7 - 0.8 * t), 4);
      blade.scale(0.4, 1, 1);
      blade.rotateX(-0.45);
      blade.translate(p.x, p.y, p.z);
      add('accent', solid(blade, spec.colors.accent), [t < 0.5 ? 'chest' : 'spine'], 6);
    }
  }
  if (P.moss) {
    // Moss tufts and a sapling on the back: a walking meadow.
    const R = mulberry32(spec.id.length * 131);
    for (let i = 0; i < P.moss; i += 1) {
      const t = R();
      const a = (R() - 0.5) * 1.6;
      const c = W('hips').lerp(W('chest'), t).add(V(Math.sin(a) * S.girth * 0.85, Math.cos(a) * S.girth * 0.9 + (P.hump ? P.hump * 0.5 : 0), 0));
      const size = S.girth * (0.28 + R() * 0.2);
      add('accent', solid(ellipsoid(size, size * 0.7, size, c.x, c.y, c.z, 10), R() < 0.5 ? spec.colors.accent : spec.colors.back), [t < 0.5 ? 'spine' : 'chest'], 5);
    }
    const top = W('spine').lerp(W('chest'), 0.55).add(V(0, S.girth * 0.9 + (P.hump || 0), 0));
    add('accent', solid(tube([top, top.clone().add(V(0, S.girth * 0.45, -0.01)), top.clone().add(V(0, S.girth * 0.9, -0.02))], [0.018, 0.015, 0.012], { radial: 6, samples: 4 }), '#6b4a2e'), ['chest', 'spine'], 6);
    add('accent', solid(ellipsoid(S.girth * 0.45, S.girth * 0.38, S.girth * 0.45, top.x, top.y + S.girth * 1.05, top.z, 12), spec.colors.accent), ['chest', 'spine'], 6);
  }
  if (P.plates) {
    // Stone plates over the back, overlapping like a shell.
    for (let i = 0; i < P.plates; i += 1) {
      const t = i / Math.max(1, P.plates - 1);
      const c = W('hips').lerp(W('chest'), t).add(V(0, S.girth * 0.85 + (P.hump || 0) * 0.7 * Math.sin(t * Math.PI), 0));
      const plate = new THREE.DodecahedronGeometry(S.girth * (0.5 + 0.25 * Math.sin(t * Math.PI)), 0);
      plate.scale(0.9, 1.5, 0.8);
      plate.rotateX(-0.35);
      plate.rotateZ((i % 2 ? 1 : -1) * 0.25);
      plate.translate(c.x, c.y, c.z);
      add('accent', solid(plate, i % 2 ? '#8a8378' : '#a59d8f'), [t < 0.5 ? 'spine' : 'chest'], 6);
    }
  }

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  // Clips. Legs point down, so negative X swings a foot forward.
  const legs = (d, amp, pairs) => [
    ...['L', 'R'].flatMap((side) => {
      const front = pairs === 'diagonal' ? (side === 'L' ? 1 : -1) : 1;
      const back = pairs === 'diagonal' ? -front : 1;
      const phase = pairs === 'bound' ? 0 : (side === 'L' ? 0 : 1);
      const swingKeys = (sign, offset) => [0, 0.5, 1].map((k) => [k * d, [Math.cos((k + offset * 0.5) * Math.PI * 2) * amp * sign, 0, 0]]);
      return [
        rot(`shoulder${side}`, swingKeys(front, phase)),
        rot(`thigh${side}`, swingKeys(back, phase + (pairs === 'bound' ? 1 : 0))),
        rot(`fore${side}`, [0, 0.25, 0.5, 0.75, 1].map((k) => [k * d, [Math.max(0, Math.sin((k + phase * 0.5) * Math.PI * 2)) * amp * 0.9, 0, 0]])),
        rot(`hock${side}`, [0, 0.25, 0.5, 0.75, 1].map((k) => [k * d, [-Math.max(0, Math.sin((k + phase * 0.5 + 0.5) * Math.PI * 2)) * amp * 0.9, 0, 0]])),
      ];
    }),
  ];
  const clips = [
    clip('idle', 3.2, [
      rot('chest', [[0, [0, 0, 0]], [1.6, [-0.03, 0, 0]], [3.2, [0, 0, 0]]]),
      rot('head', [[0, [0.05, 0.25, 0]], [1.2, [-0.05, -0.2, 0.05]], [2.4, [0.1, 0.05, -0.04]], [3.2, [0.05, 0.25, 0]]]),
      pos('hips', [[0, [0, H, -halfL * 0.55]], [1.6, [0, H - 0.008, -halfL * 0.55]], [3.2, [0, H, -halfL * 0.55]]]),
    ]),
    clip('walk', 0.9, [...legs(0.9, 0.45, 'diagonal'), rot('head', [[0, [0.05, 0, 0]], [0.45, [-0.05, 0, 0]], [0.9, [0.05, 0, 0]]])]),
    clip('run', 0.5, [
      ...legs(0.5, 0.75, 'bound'),
      rot('spine', [[0, [0.12, 0, 0]], [0.25, [-0.12, 0, 0]], [0.5, [0.12, 0, 0]]]),
      pos('root', [[0, [0, 0, 0]], [0.25, [0, 0.06, 0]], [0.5, [0, 0, 0]]]),
    ]),
    clip('attack', 0.7, [
      pos('root', [[0, [0, 0, 0]], [0.25, [0, -0.03, -0.12]], [0.42, [0, 0.03, 0.28]], [0.7, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.25, [-0.35, 0, 0]], [0.42, [0.55, 0, 0]], [0.7, [0, 0, 0]]]),
      rot('chest', [[0, [0, 0, 0]], [0.25, [-0.15, 0, 0]], [0.42, [0.2, 0, 0]], [0.7, [0, 0, 0]]]),
    ]),
    clip('hit', 0.45, [
      pos('root', [[0, [0, 0, 0]], [0.12, [0, 0.02, -0.14]], [0.45, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.12, [-0.45, 0.25, 0]], [0.45, [0, 0, 0]]]),
    ]),
    clip('faint', 1.0, [
      rot('root', [[0, [0, 0, 0]], [1.0, [0, 0, 1.35]]]),
      pos('root', [[0, [0, 0, 0]], [1.0, [0, S.girth * 0.5, 0]]]),
      rot('head', [[0, [0, 0, 0]], [1.0, [0.4, 0, 0.3]]]),
    ]),
  ];

  const ears = ['L', 'R'].map((s) => rig.bones.get(`ear${s}`));
  const tail = [rig.bones.get('tail0'), rig.bones.get('tail1')];
  const trunk = P.trunk ? [0, 1, 2].map((i) => rig.bones.get(`trunk${i}`)) : [];
  return {
    group, clips, bones: rig.bones, mats,
    height: H + S.girth + S.neck + S.headSize * 2,
    secondary(time, speed) {
      ears.forEach((b, i) => {
        const flop = P.pointedEars ? 0.06 : 0.22;
        b.rotation.set(Math.sin(time * 1.3 + i) * flop - speed * 0.05, 0, (i ? -1 : 1) * Math.sin(time * 2.7 + i * 2) * flop * 0.6);
      });
      tail.forEach((b, i) => { b.rotation.set(0.25 + speed * 0.05, Math.sin(time * (bushy ? 2.2 : 3.4) + i * 0.6) * (0.35 + speed * 0.08), 0); });
      trunk.forEach((b, i) => { b.rotation.set(Math.sin(time * 1.1 + i * 0.7) * 0.18, Math.sin(time * 0.9 + i) * 0.14, 0); });
    },
  };
}

const PLANS = { serpent, quadruped, moth, puff, mushroom, lowbody };

// Starter lines and the wild roster live in separate files; the builder sees one roster.
const ALL = { ...data.species, ...wildData.species };
// Each spec knows its own id (skin patterns look it up); stamped once so the objects - which key
// the per-species material and sculpt caches - stay the same objects.
for (const [id, s] of Object.entries(ALL)) s.id = id;

/**
 * Breathing, squash-and-stretch and a look-at on top of the clips. The spring lives on the root
 * bone's scale, which no clip animates, so it never fights the animation.
 */
function procedural(built) {
  const root = built.bones.get('root');
  const head = built.bones.get('head') || null;
  const M = motion;
  let last = null;
  let x = 0;
  let v = 0;
  let fidgetIn = M.fidget.every[0] + Math.random() * (M.fidget.every[1] - M.fidget.every[0]);
  let target = null;
  let yaw = 0;
  let pitch = 0;
  const hp = new THREE.Vector3();
  const tp = new THREE.Vector3();
  const base = new THREE.Quaternion();
  let applied = null;
  return {
    kick(amount) { v += amount; },
    lookAt(point) { target = point ? point.clone() : null; },
    update(t, speed) {
      const dt = last === null ? 0 : Math.max(0, Math.min(0.05, t - last));
      last = t;
      // Spring toward rest.
      v += (-M.spring.stiffness * x - M.spring.damping * v) * dt;
      x = Math.max(-M.spring.limit, Math.min(M.spring.limit, x + v * dt));
      if (speed < 0.1) {
        fidgetIn -= dt;
        if (fidgetIn <= 0) { v += M.fidget.kick; fidgetIn = M.fidget.every[0] + Math.random() * (M.fidget.every[1] - M.fidget.every[0]); }
      }
      const breath = speed < 0.1 ? Math.sin(t * M.breath.rate) * M.breath.amount : 0;
      const sy = 1 + x + breath;
      const sxz = 1 / Math.sqrt(Math.max(0.2, sy));
      root.scale.set(sxz, sy, sxz);
      // Head look-at, relative to how the clip has already posed the head.
      if (head) {
        let wantYaw = 0;
        let wantPitch = 0;
        if (target) {
          head.getWorldPosition(hp);
          tp.copy(target).sub(hp);
          const facing = built.group.rotation.y;
          const a = Math.atan2(tp.x, tp.z) - facing;
          wantYaw = Math.max(-M.look.maxYaw, Math.min(M.look.maxYaw, Math.atan2(Math.sin(a), Math.cos(a))));
          wantPitch = Math.max(-M.look.maxPitch, Math.min(M.look.maxPitch, -Math.atan2(tp.y, Math.hypot(tp.x, tp.z))));
        }
        const k = 1 - Math.exp(-dt * M.look.ease);
        yaw += (wantYaw - yaw) * k;
        pitch += (wantPitch - pitch) * k;
        // Clips that don't key the head leave last frame's turn in place; start from the clip's
        // pose (or the last one) so the turn never accumulates.
        if (applied && head.quaternion.equals(applied)) head.quaternion.copy(base);
        base.copy(head.quaternion);
        head.rotateY(yaw);
        head.rotateX(pitch);
        (applied ??= new THREE.Quaternion()).copy(head.quaternion);
      }
    },
  };
}

// A pool of built creatures per species. A creature object that has been drawn once keeps its
// shader state, so reusing it costs nothing; a freshly built one of an already-seen species still
// cost 150-200 ms of shader node building on its first frame (measured 2026-09-19), which read as
// the game freezing whenever a wild creature spawned. Take and give back; never dispose.
const pool = new Map();

/** A creature ready to place: from the pool when one is free, otherwise newly built. */
/**
 * A creature's visual size in metres: the largest side of its skinned meshes' bind-pose bounds.
 * (Box3.setFromObject reads 100+ m: face parts hang off bones and skinned bounds are not posed.)
 */
export function creatureExtent(c) {
  if (c.extent) return c.extent;
  const box = new THREE.Box3();
  c.group.traverse((o) => {
    if (!o.isSkinnedMesh || o.userData.outline) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox);
  });
  const size = box.getSize(new THREE.Vector3());
  c.extent = Math.max(size.x, size.y, size.z) || c.height || 0.6;
  return c.extent;
}

export function takeCreature(id) {
  const free = pool.get(id);
  const c = free && free.length ? free.pop() : buildCreature(id);
  c.group.visible = true;
  c.group.scale.setScalar(1);
  c.group.rotation.set(0, 0, 0);
  c.face?.express('idle');
  c.lookAt?.(null);
  return c;
}

/** Returns a creature to the pool (remove it from the scene first). */
export function releaseCreature(c) {
  if (!c) return;
  c.group.parent?.remove(c.group);
  if (!pool.has(c.id)) pool.set(c.id, []);
  pool.get(c.id).push(c);
}

/** Builds one creature by species id. */
export function buildCreature(id) {
  const spec = ALL[id];
  if (!spec) throw new Error(`unknown species "${id}"`);
  const plan = PLANS[spec.plan];
  if (!plan) throw new Error(`no body plan "${spec.plan}" for ${id}`);
  const built = plan(spec);
  // Outlines on the body only: on thin accent parts (filaments, quills, whiskers) they read as
  // scribbles. Eyes, wings and glow stay clean.
  const outlined = [];
  built.group.traverse((o) => { if (o.isSkinnedMesh && o.material === built.mats.body) outlined.push(o); });
  addOutlines(built.group, outlined, 'creature');
  // The face and the procedural motion ride along with the secondary motion every caller already
  // runs each frame (after the clip has posed the skeleton, so they layer on top of it).
  const face = built.group.userData.face || null;
  const body = procedural(built);
  const secondary = built.secondary;
  built.secondary = (t, speed) => { secondary(t, speed); body.update(t, speed); face?.update(t); };
  return { id, spec, ...built, face, kick: body.kick, lookAt: body.lookAt };
}

export const SPECIES_IDS = Object.keys(ALL);

/** True once a species has a built design (until then the spawner uses a stand-in). */
export const hasDesign = (id) => Boolean(ALL[id]);

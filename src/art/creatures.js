// Creatures, built from body plans. A plan turns a species' proportions and parts into a
// smooth-skinned rig with its own clips, and returns a `secondary` updater for the parts that
// should react rather than loop: whiskers, ears, trunks, tails, a dangling chain link.
//
// Every creature faces +Z in bind pose and stands (or floats) with its lowest point at y = 0.
import * as THREE from 'three/webgpu';
import data from '../../data/creatures.json';
import wildData from '../../data/creatures-wild.json';
import conceptData from '../../data/concepts.json';
import { moth } from './plans/moth.js';
import { puff } from './plans/puff.js';
import { mushroom } from './plans/mushroom.js';
import { lowbody } from './plans/lowbody.js';
import { dragon } from './plans/dragon.js';
import {
  V, ellipsoid, solid, paint, addEyes, emptyPieces, adder, creatureMaterials, addFlame,
  defineSkeleton, assemble, rot, pos, clip, tube, aim,
} from './creatureKit.js';
import { mulberry32 } from '../world/noise.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelMaterial, withoutSculpt } from './creatureKit.js';
import { addOutlines } from '../render/stylized.js';
import motion from '../../data/motion.json';

/** When set (an array), fur locks are recorded here instead of built: see src/dev/exportCreature.js. */
let lockCapture = null;
export function captureLocks(list) { lockCapture = list; }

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

  // Head: skull, snout, horn nubs, eyes. `headShape` scales the skull, `snout` the snout, and
  // `eyeSpread` < 0.55 turns the eyes from the sides of the head toward the front.
  const P = spec.parts;
  const [hx, hy, hz] = P.headShape || [1, 1, 1];
  const sn = P.snout || 1;
  add('body', paint(ellipsoid(headSize * 0.9 * hx, headSize * 0.72 * hy, headSize * 1.05 * hz, headPos.x, headPos.y, headPos.z), spec.colors), ['head'], 8);
  add('body', paint(ellipsoid(headSize * 0.55 * sn, headSize * 0.42 * sn, headSize * 0.7 * sn, headPos.x, headPos.y - headSize * 0.18, headPos.z + headSize * (0.85 + (sn - 1) * 0.3)), spec.colors), ['head'], 8);
  if (P.hornNubs) {
    for (const s of [-1, 1]) {
      // `hornSize` > 1 grows the nubs into small swept-back horns.
      const hs = P.hornSize || 1;
      const b = headPos.clone().add(V(s * headSize * 0.42, headSize * 0.55, -headSize * 0.3));
      const horn = hs > 1
        ? tube([b, b.clone().add(V(s * headSize * 0.1 * hs, headSize * 0.25 * hs, -headSize * 0.25 * hs)), b.clone().add(V(s * headSize * 0.14 * hs, headSize * 0.32 * hs, -headSize * 0.55 * hs))], [headSize * 0.15, headSize * 0.1, 0.003], { radial: 10, samples: 12 })
        : new THREE.ConeGeometry(headSize * 0.16, headSize * 0.6, 8).rotateX(-0.9).translate(b.x + 0 * s, b.y + headSize * 0.07, b.z - headSize * 0.05);
      add('accent', solid(horn, spec.colors.accent), ['head'], 8);
    }
  }
  addEyes(add, headPos.clone().add(V(0, headSize * 0.22, headSize * (P.eyeForward || 0.58))), headSize * 0.24 * (spec.size.eyeSize || 1), headSize * (P.eyeSpread || 0.55), ['head'], { anime: spec.eyes || null });
  if (P.tailFlame) addFlame(add, spinePts[0], P.tailFlame, ['s0'], spec.colors.accent);
  if (P.flameMane) {
    // A mane of small flames over the crown and down the back of the head.
    for (let i = 0; i < P.flameMane; i += 1) {
      const t = i / Math.max(1, P.flameMane - 1);
      const at = headPos.clone().add(V((t - 0.5) * headSize * 0.9, headSize * (0.55 - Math.abs(t - 0.5) * 0.3), -headSize * (0.35 + Math.abs(t - 0.5) * 0.2)));
      addFlame(add, at, headSize * (0.55 - Math.abs(t - 0.5) * 0.35), ['head'], spec.colors.accent, 0.9);
    }
  }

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
  const carry = S.carriage || 0;
  const tailSet = S.tailSet || 0;
  // FINALS-PLAN (Zenithowl flies, Arnav 2026-10-23): `size.hover` lifts the whole body that far
  // off the ground with the legs tucked and trailing; `parts.wings` (span, m) adds wing bones on
  // the shoulders that beat in `secondary`, faster with speed. Both default to off.
  const hover = S.hover || 0;
  const span = P.wings || 0;
  // How a body moves at its size: a stately giant takes slow long strides with a steady head, a
  // prowler keeps low and short, a light runner quick and springy. Default is the baby gait.
  const G = { default: { walk: 1, stride: 1, bob: 1, idle: 1 }, stately: { walk: 1.4, stride: 1.15, bob: 0.4, idle: 1.5 },
    prowl: { walk: 1.2, stride: 0.8, bob: 1.6, idle: 1.2 }, light: { walk: 0.8, stride: 1.2, bob: 0.7, idle: 0.9 } }[spec.gait || 'default'];

  const specs = [
    { name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] },
    { name: 'hips', parent: 'root', offset: [0, H + hover, -halfL * 0.55] },
    { name: 'spine', parent: 'hips', offset: [0, 0.02, halfL * 0.55] },
    { name: 'chest', parent: 'spine', offset: [0, 0.03, halfL * 0.6] },
    // FINALS-PLAN F2: `carriage` raises the head (+, a proud stance) or drops it forward (-, a
    // prowl); `tailSet` lifts the tail (+) or hangs it (-). Both default to 0, which leaves every
    // existing creature's skeleton exactly as it was (x * 1 and x + 0 are exact).
    { name: 'neck', parent: 'chest', offset: [0, S.girth * 0.55 * (1 + carry * 0.5), halfL * 0.25 * (1 - carry * 0.3)] },
    { name: 'head', parent: 'neck', offset: [0, S.neck * (1 + carry * 0.6), S.neck * 0.45 * (1 - carry * 0.5)], tail: [0, 0, S.headSize * 1.3] },
    { name: 'tail0', parent: 'hips', offset: [0, S.girth * 0.35 + S.girth * 0.3 * tailSet, -S.girth * 0.7] },
    { name: 'tail1', parent: 'tail0', offset: [0, S.tail * 0.15 + S.tail * 0.5 * tailSet, -S.tail * 0.5 * (1 - Math.abs(tailSet) * 0.4)], tail: [0, S.tail * 0.2 + S.tail * 0.4 * tailSet, -S.tail * 0.5] },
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
  if (span) {
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      specs.push({ name: `wing${side}0`, parent: 'chest', offset: [s * S.girth * 0.45, S.girth * 0.6, -S.girth * 0.1] });
      specs.push({ name: `wing${side}1`, parent: `wing${side}0`, offset: [s * span * 0.45, span * 0.05, -span * 0.15] });
      specs.push({ name: `wing${side}2`, parent: `wing${side}1`, offset: [s * span * 0.45, -span * 0.02, -span * 0.2], tail: [s * span * 0.2, 0, -span * 0.2] });
    }
  }
  if (P.chain) {
    // The broken end of the collar, where the dangling chain hangs from (it swings on this bone).
    specs.push({ name: 'chain', parent: 'neck', offset: [S.girth * 0.32, S.neck * 0.3 - S.girth * 0.5, S.neck * 0.2 + S.girth * 0.38], tail: [0, -0.05, 0] });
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
  add('body', paint(tube(bodyPts, [S.girth * 0.55, S.girth * 0.95, S.girth, S.girth * 1.02, S.girth * 0.75, S.girth * 0.55], { radial: 18, samples: 30, flatten: 0.95 }), spec.colors, { stripes: P.stripes || 0 }),
    ['hips', 'spine', 'chest', 'neck'], 3);

  if (P.hump) {
    const c = W('spine').lerp(W('chest'), 0.6).add(V(0, S.girth * 0.72, -S.girth * 0.1));
    add('body', paint(ellipsoid(S.girth * 0.8, P.hump, S.girth * 1.0, c.x, c.y, c.z), { ...spec.colors, body: spec.colors.back, belly: spec.colors.body }), ['chest', 'spine'], 4);
  }

  // Head and muzzle; big eyes are what make a base form read as a baby.
  const h = W('head').add(V(0, 0, S.headSize * 0.35));
  const [hx, hy, hz] = P.headShape || [1, 1, 1];
  add('body', paint(ellipsoid(S.headSize * 0.95 * hx, S.headSize * 0.85 * hy, S.headSize * hz, h.x, h.y, h.z), spec.colors), ['head', 'neck'], 6);
  // Muzzle; `snout` scales it (a small snout keeps the head's own colour on the face).
  const sn = P.snout || 1;
  add('body', paint(ellipsoid(S.headSize * 0.55 * sn, S.headSize * 0.45 * sn, S.headSize * 0.62 * sn, h.x, h.y - S.headSize * (0.28 + (1 - sn) * 0.2), h.z + S.headSize * (0.72 + (1 - sn) * 0.25)), { ...spec.colors, body: spec.colors.belly }), ['head'], 8);
  addEyes(add, h.clone().add(V(0, S.headSize * 0.14, S.headSize * 0.68)), S.headSize * 0.22 * (S.eyeSize || 1), S.headSize * 0.46, ['head'], { anime: spec.eyes || null });

  // CREATURE-PLAN CD4 silhouette fur: clumps of tapered locks that break the smooth outline.
  // A lock: a tapered tube that leaves along `dir` and droops back and down at the tip. Three
  // per call, fanned a little, so a tuft reads as soft hair rather than a spike.
  const fr = mulberry32((spec.id || 'x').length * 977);
  const lock = (at, dir, len, r, hex, bones) => {
    const d = dir.clone().normalize();
    for (let j = 0; j < 3; j += 1) {
      const jd = d.clone().add(V((fr() - 0.5) * 0.5, (fr() - 0.5) * 0.4, (fr() - 0.5) * 0.4)).normalize();
      const l = len * (0.75 + fr() * 0.35);
      const a = at.clone().add(V((fr() - 0.5) * r, (fr() - 0.5) * r, (fr() - 0.5) * r));
      const pts = [a, a.clone().addScaledVector(jd, l * 0.5).add(V(0, -l * 0.04, -l * 0.08)), a.clone().addScaledVector(jd, l).add(V(0, -l * 0.22, -l * 0.25))];
      const radii = [r * (j ? 0.8 : 1), r * 0.75, r * 0.12];
      // The Blender pass (src/dev/exportCreature.js) takes the locks as curves instead of mesh.
      if (lockCapture) { lockCapture.push({ pts: pts.map((p) => p.toArray()), radii, hex, bone: bones[0] }); continue; }
      const g = tube(pts, radii, { radial: 12, samples: 14 });
      delete g.userData.sdf;
      add('body', solid(g, hex), bones, 8);
    }
  };
  if (P.cheekTufts) {
    for (const s of [-1, 1]) {
      for (let i = 0; i < P.cheekTufts; i += 1) {
        const k = i / Math.max(1, P.cheekTufts - 1);
        const at = h.clone().add(V(s * S.headSize * 0.78, -S.headSize * (0.15 + k * 0.35), S.headSize * (0.05 - k * 0.2)));
        // `cheekScale` shrinks the tufts; `cheekColor` picks a colour key (the head's own colour
        // reads as fluffy cheeks, the pale one as a beard).
        const cs = P.cheekScale || 1;
        lock(at, V(s * 1, -0.25 - k * 0.45, -0.35), S.headSize * (0.62 - k * 0.15) * cs, S.headSize * 0.15 * cs, spec.colors[P.cheekColor || 'belly'], ['head']);
      }
    }
  }
  if (P.crest) {
    for (let i = 0; i < P.crest; i += 1) {
      const a = (i - (P.crest - 1) / 2) * 0.35;
      const at = h.clone().add(V(Math.sin(a) * S.headSize * 0.25, S.headSize * 0.78, -S.headSize * 0.15));
      lock(at, V(Math.sin(a) * 0.6, 1, -0.9), S.headSize * (0.55 - Math.abs(a) * 0.4), S.headSize * 0.13, spec.colors.back, ['head']);
    }
  }
  if (P.backFluff) {
    // Clumps along the spine, swept back: the outline reads as fur from the side.
    for (let i = 0; i < P.backFluff; i += 1) {
      const t = i / Math.max(1, P.backFluff - 1);
      const at = W('neck').lerp(W('hips'), t).add(V(0, S.girth * (0.92 - 0.1 * t), 0));
      lock(at, V(0, 0.55, -1), S.girth * (0.75 - 0.25 * t), S.girth * 0.26, spec.colors.body, [t < 0.5 ? 'chest' : 'spine']);
    }
  }
  if (P.elbowTufts) {
    // A tuft at the back of each shoulder and haunch.
    for (const s of [-1, 1]) {
      for (const [bone, back] of [[`shoulder${s > 0 ? 'L' : 'R'}`, 1], [`thigh${s > 0 ? 'L' : 'R'}`, 1]]) {
        const at = W(bone).add(V(s * S.girth * 0.35, -S.girth * 0.1, -S.girth * 0.25 * back));
        lock(at, V(s * 0.6, -0.2, -1), S.girth * 0.6, S.girth * 0.22, spec.colors.body, [bone]);
      }
    }
  }
  if (P.ruffLocks) {
    // A wind-swept mane: a ring of locks round the neck, all streaming back.
    const n = W('neck').lerp(W('chest'), 0.3);
    for (let i = 0; i < P.ruffLocks; i += 1) {
      const a = (i / P.ruffLocks) * Math.PI * 2;
      const at = n.clone().add(V(Math.cos(a) * S.girth * 0.85, Math.sin(a) * S.girth * 0.8 + S.girth * 0.2, 0));
      lock(at, V(Math.cos(a) * 0.5, Math.sin(a) * 0.35 + 0.15, -1), S.girth * 1.1, S.girth * 0.3, Math.sin(a) < -0.2 ? spec.colors.belly : spec.colors.body, ['neck', 'chest']);
    }
  }
  if (P.chestRuff) {
    const c = W('chest').lerp(W('neck'), 0.5).add(V(0, -S.girth * 0.15, S.girth * 0.75));
    for (let i = 0; i < P.chestRuff; i += 1) {
      const a = (i / Math.max(1, P.chestRuff - 1) - 0.5) * 1.6;
      // `ruffScale` < 1 makes a short, wide bib instead of long hanging fingers.
      const rs = P.ruffScale || 1;
      lock(c.clone().add(V(Math.sin(a) * S.girth * 0.55, -Math.abs(a) * S.girth * 0.2, 0)), V(Math.sin(a) * 0.5, -0.8, 0.6), S.girth * 0.85 * rs, S.girth * 0.28 * (0.6 + rs * 0.4) / Math.max(0.6, rs), spec.colors.belly, ['chest', 'neck']);
    }
  }

  // Ears: leaves that flop (calf) or points that stand (cub).
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const base = W(`ear${side}`);
    const ear = P.pointedEars ? new THREE.ConeGeometry(S.ear * 0.42, S.ear, 10) : ellipsoid(S.ear * 0.55, S.ear * 0.75, S.ear * 0.14, 0, 0, 0, 12);
    if (P.pointedEars) ear.translate(0, S.ear * 0.5, 0);
    ear.rotateZ(-s * (P.pointedEars ? 0.35 : 1.85));
    ear.translate(base.x + (P.pointedEars ? 0 : s * S.ear * 0.35), base.y, base.z);
    add('body', paint(ear, { ...spec.colors, belly: spec.colors.back }), [`ear${side}`], 8);
    if (P.innerEars) {
      // A lighter inner ear, set just in front of the outer one.
      // Pointed ears get a cone; round flaps get a flat oval on the front of the flap.
      const inner = P.pointedEars
        ? new THREE.ConeGeometry(S.ear * 0.26, S.ear * 0.75, 8).translate(0, S.ear * 0.4, 0).scale(1, 1, 0.45).rotateZ(-s * 0.35)
          .translate(base.x, base.y + S.ear * 0.04, base.z + S.ear * 0.14)
        : ellipsoid(S.ear * 0.36, S.ear * 0.5, S.ear * 0.08, 0, 0, 0, 12).rotateZ(-s * 1.85)
          .translate(base.x + s * S.ear * 0.35, base.y, base.z + S.ear * 0.1);
      add('body', solid(inner, spec.colors.belly), [`ear${side}`], 8);
    }
  }

  // Legs, with oversized paws where the design calls for them.
  for (const side of ['L', 'R']) {
    const lg = S.legGirth || S.girth * 0.37;
    for (const [top, mid, low, r0] of [[`shoulder${side}`, `fore${side}`, `paw${side}`, lg * 0.92], [`thigh${side}`, `hock${side}`, `foot${side}`, lg * 1.08]]) {
      const pts = [W(top).add(V(0, S.girth * 0.45, 0)), W(top), W(mid), W(low)];
      add('body', paint(tube(pts, [r0 * 1.15, r0, r0 * 0.72, r0 * 0.62], { radial: 12, samples: 16 }), spec.colors, { backAmount: 0.2 }), [top, mid, low, 'chest', 'hips'], 4);
      const p = W(low);
      add('body', paint(ellipsoid(paw * 0.64, paw * 0.56, paw * 0.86, p.x, paw * 0.5, p.z + paw * 0.2, 14), { ...spec.colors, body: P.socks ? spec.colors.belly : spec.colors.back }, { backAmount: P.socks ? 0 : 0.3 }), [low], 8);
    }
  }

  // Tail.
  const tailPts = [W('tail0').add(V(0, 0, S.girth * 0.3)), W('tail0'), W('tail1'), W('tail1').add(V(0, S.tail * 0.2, -S.tail * 0.5))];
  const bushy = spec.type === 'wind';
  const fluff = P.tailFluff || 1;
  add('body', paint(tube(tailPts, (bushy ? [0.03, 0.05, 0.07, 0.01] : [0.025, 0.02, 0.014, 0.004]).map((r) => r * fluff), { radial: 10, samples: 14 }), spec.colors), ['tail0', 'tail1', 'hips'], 4);
  if (P.tailFlame) addFlame(add, tailPts[3], P.tailFlame, ['tail1'], spec.colors.accent);
  if (P.tailCloud) {
    // A tail of stacked puffs that swell toward the tip, like a cloud caught in a curl.
    for (let k = 0; k < 4; k += 1) {
      const t = 0.3 + k * 0.23;
      const at = tailPts[1].clone().lerp(tailPts[3], t).add(V(0, P.tailCloud * 0.2 * k, 0));
      const r = P.tailCloud * (0.45 + k * 0.2);
      add('body', paint(ellipsoid(r, r * 0.9, r, at.x, at.y, at.z, 14), { ...spec.colors, body: k === 3 ? spec.colors.belly : spec.colors.body }), ['tail1', 'tail0'], 6);
    }
  }
  if (P.shackles) {
    // Broken iron shackles on the forelegs, each trailing a link: the chain it was found in.
    for (const side of ['L', 'R']) {
      const c = W(`fore${side}`).lerp(W(`paw${side}`), 0.35);
      const ring = new THREE.TorusGeometry((S.legGirth || 0.06) * 1.35, 0.012, 8, 20);
      ring.rotateX(Math.PI / 2);
      ring.translate(c.x, c.y, c.z);
      add('sclera', solid(ring, '#5d5852'), [`fore${side}`], 8);
      const link = new THREE.TorusGeometry(0.02, 0.006, 6, 12);
      link.scale(1, 1.4, 1);
      link.translate(c.x + (side === 'L' ? 1 : -1) * (S.legGirth || 0.06) * 1.3, c.y - 0.03, c.z);
      add('sclera', solid(link, '#77726a'), [`fore${side}`], 8);
    }
  }
  if (P.wingNubs) {
    // Little dragon wings: three fingers of a fan per side on the shoulders, too small to fly.
    for (const s of [-1, 1]) {
      const root = W('chest').add(V(s * S.girth * 0.5, S.girth * 0.75, -S.girth * 0.1));
      for (let k = 0; k < 3; k += 1) {
        const dir = V(s * (0.9 - k * 0.15), 0.55 + k * 0.25, -0.45 - k * 0.2).normalize();
        const len = P.wingNubs * (1 - k * 0.2);
        const blade = new THREE.ConeGeometry(S.girth * 0.22, len, 5).translate(0, len / 2, 0);
        blade.scale(1, 1, 0.3);
        add('accent', solid(aim(blade, dir, root), k ? spec.colors.back : spec.colors.accent), ['chest'], 8);
      }
    }
  }
  if (P.tailTip) {
    const tip = W('tail1').lerp(tailPts[3], 0.75);
    add('body', solid(ellipsoid(0.05 * fluff, 0.07 * fluff, 0.06 * fluff, tip.x, tip.y, tip.z, 14), spec.colors.belly), ['tail1'], 6);
  }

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
    const band = P.chain ? 0.022 : 0.014;
    const collar = new THREE.TorusGeometry(S.girth * 0.62, band, 8, 26, Math.PI * 1.75);
    collar.rotateX(Math.PI / 2 - 0.5);
    collar.rotateY(0.4);
    collar.translate(n.x, n.y, n.z);
    if (P.chain) {
      // An iron band with rivets, and a broken chain of `chain` links swinging from it.
      add('sclera', solid(collar, '#5d5852'), ['neck', 'chest'], 6);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 1.75 + 0.3;
        const rv = new THREE.Vector3(Math.cos(a) * S.girth * 0.62, Math.sin(a) * S.girth * 0.62, band * 0.9).applyEuler(new THREE.Euler(Math.PI / 2 - 0.5, 0.4, 0, 'YXZ'));
        add('sclera', solid(ellipsoid(0.008, 0.008, 0.008, n.x + rv.x, n.y + rv.y, n.z + rv.z, 6), '#a8a29a'), ['neck'], 8);
      }
      const top = W('chain');
      const size = 0.027;
      for (let i = 0; i < P.chain; i += 1) {
        const ring = new THREE.TorusGeometry(size, size * 0.3, 6, 14);
        ring.scale(1, 1.45, 1);
        if (i % 2) ring.rotateY(Math.PI / 2);
        ring.translate(top.x, top.y - size * 1.1 - i * size * 2.1, top.z);
        add('sclera', solid(ring, i === P.chain - 1 ? '#7a6250' : '#77726a'), ['chain'], 8);
      }
    } else add('accent', solid(collar, '#4a3a2e'), ['neck', 'chest'], 6);
    specs.push();
    link = { centre: n.clone().add(V(0, -S.girth * 0.62, S.girth * 0.2)) };
    if (!P.chain) {
      const ring = new THREE.TorusGeometry(0.028, 0.009, 6, 14);
      ring.translate(link.centre.x, link.centre.y, link.centre.z);
      add('accent', solid(ring, '#8d8a84'), ['neck'], 8);
    }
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
  if (P.stoneCap) {
    // A rounded stone set into the crown: the calf that is "heavy as a stone".
    const c = h.clone().add(V(0, S.headSize * 0.82, -S.headSize * 0.1));
    const stone = new THREE.DodecahedronGeometry(S.headSize * P.stoneCap, 1);
    stone.scale(1.15, 0.55, 1);
    stone.translate(c.x, c.y, c.z);
    add('accent', solid(stone, '#7d7468'), ['head'], 8);
  }
  if (P.plates) {
    // Stone plates over the back, overlapping like a shell.
    for (let i = 0; i < P.plates; i += 1) {
      const t = i / Math.max(1, P.plates - 1);
      const c = W('hips').lerp(W('chest'), t).add(V(0, S.girth * 0.85 + (P.hump || 0) * 0.7 * Math.sin(t * Math.PI), 0));
      const plate = new THREE.DodecahedronGeometry(S.girth * (0.5 + 0.25 * Math.sin(t * Math.PI)) * (P.pebbles ? 0.8 : 1), P.pebbles ? 1 : 0);
      if (P.pebbles) plate.scale(1.1, 0.6, 1.0);
      else plate.scale(0.9, 1.5, 0.8);
      plate.rotateX(-0.35);
      plate.rotateZ((i % 2 ? 1 : -1) * 0.25);
      plate.translate(c.x, c.y + (P.pebbles ? S.girth * 0.05 : 0), c.z);
      add('accent', solid(plate, P.pebbles ? (i % 2 ? '#7d7468' : '#948a7c') : (i % 2 ? '#8a8378' : '#a59d8f')), [t < 0.5 ? 'spine' : 'chest'], 6);
    }
  }

  if (span) {
    // Wind-ribbon wings: a fan of long streamers from the shoulder out along the wing bones.
    for (const side of ['L', 'R']) {
      const b0 = W(`wing${side}0`), b1 = W(`wing${side}1`), b2 = W(`wing${side}2`);
      for (let r = 0; r < 4; r += 1) {
        const drop = V(0, -r * span * 0.05, -r * span * 0.12);
        const pts = [b0, b1.clone().add(drop.clone().multiplyScalar(0.6)), b2.clone().add(drop)];
        add('body', paint(tube(pts, [S.girth * 0.12, S.girth * 0.08, 0.004], { radial: 6, samples: 12, flatten: 0.3 }), spec.colors),
          [`wing${side}0`, `wing${side}1`, `wing${side}2`], 4);
      }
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
  // Flying: forelegs swept back and folded, hind legs trailing, with a slow paddle.
  const tuck = (d, amp) => ['L', 'R'].flatMap((side, k) => [
    rot(`shoulder${side}`, [0, 0.5, 1].map((q) => [q * d, [0.6 + Math.sin((q + k * 0.5) * Math.PI * 2) * amp, 0, 0]])),
    rot(`fore${side}`, [[0, [0.55, 0, 0]], [d, [0.55, 0, 0]]]),
    rot(`thigh${side}`, [0, 0.5, 1].map((q) => [q * d, [0.95 + Math.sin((q + k * 0.5 + 0.25) * Math.PI * 2) * amp, 0, 0]])),
    rot(`hock${side}`, [[0, [0.35, 0, 0]], [d, [0.35, 0, 0]]]),
  ]);
  const stride = (d, amp, pairs) => (hover ? tuck(d, amp * 0.3) : legs(d, amp, pairs));
  const clips = [
    clip('idle', 3.2 * G.idle, [
      ...(hover ? tuck(3.2 * G.idle, 0.06) : []),
      rot('chest', [[0, [0, 0, 0]], [1.6 * G.idle, [-0.03, 0, 0]], [3.2 * G.idle, [0, 0, 0]]]),
      rot('head', [[0, [0.05, 0.25, 0]], [1.2 * G.idle, [-0.05, -0.2, 0.05]], [2.4 * G.idle, [0.1, 0.05, -0.04]], [3.2 * G.idle, [0.05, 0.25, 0]]]),
      pos('hips', [[0, [0, H + hover, -halfL * 0.55]], [1.6 * G.idle, [0, H + hover - 0.008 - hover * 0.08, -halfL * 0.55]], [3.2 * G.idle, [0, H + hover, -halfL * 0.55]]]),
    ]),
    clip('walk', 0.9 * G.walk, [...stride(0.9 * G.walk, 0.45 * G.stride, 'diagonal'),
      rot('head', [[0, [0.05 * G.bob, 0, 0]], [0.45 * G.walk, [-0.05 * G.bob, 0, 0]], [0.9 * G.walk, [0.05 * G.bob, 0, 0]]])]),
    clip('run', 0.5, [
      ...stride(0.5, 0.75, 'bound'),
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
  const chainBone = P.chain ? rig.bones.get('chain') : null;
  const wings = span ? ['L', 'R'].map((sd) => [0, 1, 2].map((i) => rig.bones.get(`wing${sd}${i}`))) : [];
  return {
    group, clips, bones: rig.bones, mats, wingBones: wings,
    height: H + S.girth + S.neck + S.headSize * 2,
    secondary(time, speed) {
      ears.forEach((b, i) => {
        const flop = P.pointedEars ? 0.06 : 0.22;
        b.rotation.set(Math.sin(time * 1.3 + i) * flop - speed * 0.05, 0, (i ? -1 : 1) * Math.sin(time * 2.7 + i * 2) * flop * 0.6);
      });
      tail.forEach((b, i) => { b.rotation.set(0.25 + speed * 0.05, Math.sin(time * (bushy ? 2.2 : 3.4) + i * 0.6) * (0.35 + speed * 0.08), 0); });
      trunk.forEach((b, i) => { b.rotation.set(Math.sin(time * 1.1 + i * 0.7) * 0.18, Math.sin(time * 0.9 + i) * 0.14, 0); });
      // The chain swings like a pendulum, further when running.
      chainBone?.rotation.set(Math.sin(time * 2.4) * (0.18 + speed * 0.06) - speed * 0.12, 0, Math.sin(time * 1.7 + 1) * 0.16);
      // Wing beats: a slow, wide stroke hovering, quicker in flight; the outer joints follow
      // through a beat behind, so the ribbons ripple instead of flapping as boards.
      wings.forEach((w, k) => {
        const sd = k ? -1 : 1;
        const rate = 3.2 + speed * 0.9;
        w.forEach((b, i) => {
          b.rotation.set(-speed * 0.04 * i, 0, sd * ((i ? 0.12 : 0.25) + Math.sin(time * rate - i * 0.9) * (i ? 0.35 : 0.5)));
        });
      });
    },
  };
}

const PLANS = { serpent, quadruped, moth, puff, mushroom, lowbody, dragon };

// Starter lines and the wild roster live in separate files; the builder sees one roster.
// Design concepts (data/concepts.json) are dev-only blockouts for review, never in the game.
const ALL = { ...data.species, ...wildData.species, ...(import.meta.env?.DEV ? conceptData.species : {}) };
// Each spec knows its own id (skin patterns look it up); stamped once so the objects - which key
// the per-species material and sculpt caches - stay the same objects.
for (const [id, s] of Object.entries(ALL)) s.id = id;

/**
 * Breathing, squash-and-stretch and a look-at on top of the clips. The spring lives on the root
 * bone's scale, which no clip animates, so it never fights the animation.
 */
function procedural(built, k = 1) {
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
      // `spec.scale` (final forms) grows the whole creature on the same skeleton.
      root.scale.set(sxz * k, sy * k, sxz * k);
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
  // the boot's shader warm-up shows every face part; a forged model keeps its painted face only
  if (c.forged) c.group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) o.visible = false; });
  return c;
}

/** Returns a creature to the pool (remove it from the scene first). */
export function releaseCreature(c) {
  if (!c) return;
  c.group.parent?.remove(c.group);
  if (!pool.has(c.id)) pool.set(c.id, []);
  pool.get(c.id).push(c);
}

// Authored bodies (CREATURE-PLAN CD6): species with a `model` get their body mesh from a .glb made
// by tools/blender/ (refine.py, bake.py). It replaces the procedural body on the same skeleton;
// eyes, face, accents and clips stay procedural.
const models = new Map();

/**
 * Loads every species' authored model. Call once at boot, before any creature is built.
 * Forged models are packed by gltfpack (meshopt geometry, KTX2/Basis textures - UPGRADE-PLAN step 5;
 * tools/pack-models.sh) and need the renderer, to pick a GPU texture format the KTX2 transcoder
 * (public/basis/) can target. Without one, KTX2 models fail to load and keep their procedural body.
 */
export async function preloadModels(renderer) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (renderer) loader.setKTX2Loader(new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer));
  await Promise.all(Object.entries(ALL).filter(([, s]) => s.model || s.forged).map(async ([id, s]) => {
    // A body not baked yet keeps its procedural one instead of stopping the boot.
    // Forged bodies (FORGE-PLAN stage 2): mesh-forge models bound to the game skeleton at their own joint
    // positions. ?models=legacy shows the old authored ones, for side-by-side shots.
    const url = (!LEGACY && s.forged) || s.model;
    try { models.set(id, { gltf: await loader.loadAsync(url), forged: url === s.forged }); } catch { console.warn(`no model yet for ${id}: ${url}`); }
  }));
}
const LEGACY = typeof location !== 'undefined' && new URLSearchParams(location.search).get('models') === 'legacy';

/** Swaps the procedural body for the authored one, binding it to the same bones by name. */
function useModel(built, spec, { gltf, forged }) {
  let src = null;
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !src) src = o; });
  const old = [];
  built.group.traverse((o) => { if (o.isSkinnedMesh && o.material === built.mats.body) old.push(o); });
  if (!src || !old.length) return;
  const skeleton = old[0].skeleton;
  if (forged) adoptJoints(built, skeleton, gltf);
  const index = new Map(skeleton.bones.map((b, i) => [b.name, i]));
  const remap = src.skeleton.bones.map((b) => index.get(b.name) ?? 0);
  const geo = src.geometry.clone();
  gltf.scene.updateMatrixWorld(true);
  geo.applyMatrix4(src.bindMatrix);
  const si = geo.attributes.skinIndex;
  for (let i = 0; i < si.count * 4; i += 1) si.array[i] = remap[si.array[i]];
  si.needsUpdate = true;
  // The outline hull takes its colour from vertex colours; give it the body's own.
  const c = new THREE.Color(spec.colors.body);
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
  const mesh = new THREE.SkinnedMesh(geo, modelMaterial(spec, src.material.map, src.material.normalMap, src.material.emissiveMap, forged));
  mesh.bind(skeleton, old[0].bindMatrix);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  for (const o of old) o.parent.remove(o);
  built.group.add(mesh);
  built.modelMesh = mesh;
  if (forged) {
    // the painted model has its own eyes and face: hide the procedural face, eyes and accents
    built.group.traverse((o) => { if (o.isMesh && o !== mesh) o.visible = false; });
    built.group.userData.face = null;
    built.forged = true;
  }
}

/** Moves the game bones onto the forged model's joints (world positions, by name), keeping the game's bone
 *  orientations (the clips' rotations assume them), and shifts the clips' hips position keys by the same amount.
 *  Joints in the wrong place bend the skin around the wrong pivot (Cinderlet's were ~0.2 off). */
function adoptJoints(built, skeleton, gltf) {
  const target = new Map();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isBone) target.set(o.name, o.getWorldPosition(new THREE.Vector3())); });
  built.group.updateMatrixWorld(true);
  const shift = new Map();
  const visit = (b) => {
    const t = target.get(b.name);
    if (t) {
      const before = b.position.clone();
      b.position.copy(b.parent.worldToLocal(t.clone()));
      b.updateMatrixWorld(true);
      shift.set(b.name, b.position.clone().sub(before));
    }
    for (const c of b.children) if (c.isBone) visit(c);
  };
  for (const b of skeleton.bones) if (!b.parent?.isBone) visit(b);
  skeleton.calculateInverses();
  for (const c of built.clips || []) {
    for (const tr of c.tracks) {
      const d = tr.name.endsWith('.position') && shift.get(tr.name.slice(0, -9));
      if (d && tr.name !== 'root.position') for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] += d.x; tr.values[i + 1] += d.y; tr.values[i + 2] += d.z; }
    }
  }
}

// Retargeted Mesh2Motion clips (CC0; tools/blender/m2m_retarget.py). A species' `clips` maps a clip name to one of
// them, e.g. { "walk": "horse/walk" } (Arnav 2026-11-07: shippable animation, UniMate is non-commercial).
const M2M = import.meta.glob('../../data/clips/*/*.json', { eager: true, import: 'default' });
const LOOPS = new Set(['idle', 'walk', 'run']);
const NOCLIPS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('noclips'); // compare with the plan's own clips
function useClips(built, map) {
  const hips = built.bones.get('hips').position.clone();
  for (const [name, src] of Object.entries(map)) {
    const d = M2M[`../../data/clips/${src}.json`];
    if (!d) { console.warn(`no clip ${src}`); continue; }
    const old = built.clips.find((c) => c.name === name);
    // looping states keep the plan's timing (the walk speed is tuned to it); one-shots keep their own
    const dur = LOOPS.has(name) && old ? old.duration : d.duration;
    const times = Array.from({ length: d.frames }, (_, i) => (i / (d.frames - 1)) * dur);
    const tracks = Object.entries(d.tracks).filter(([b]) => built.bones.has(b))
      .map(([b, v]) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, v));
    const hv = d.hips.map((x, i) => hips.getComponent(i % 3) + x * hips.y);
    tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, hv));
    built.clips = built.clips.filter((c) => c.name !== name).concat(new THREE.AnimationClip(name, dur, tracks));
    // clips that move the wings take them over from the secondary wing beat
    if (d.tracks.wingL0) built.wingBones?.splice(0);
  }
}

/** Builds one creature by species id. `authored: false` skips its model (the Blender export). */
export function buildCreature(id, { authored = true } = {}) {
  const spec = ALL[id];
  if (!spec) throw new Error(`unknown species "${id}"`);
  const plan = PLANS[spec.plan];
  if (!plan) throw new Error(`no body plan "${spec.plan}" for ${id}`);
  // An authored model replaces the sculpted body, so it is not sculpted at all (only its skeleton
  // and the face, seated on the unsculpted pieces, are kept).
  const replaced = models.has(id) && authored;
  const built = replaced ? withoutSculpt(() => plan(spec)) : plan(spec);
  if (spec.clips && !LEGACY && !NOCLIPS) useClips(built, spec.clips);
  if (models.has(id) && authored) useModel(built, spec, models.get(id));
  // Outlines on the body only: on thin accent parts (filaments, quills, whiskers) they read as
  // scribbles. Eyes, wings and glow stay clean.
  const outlined = [];
  built.group.traverse((o) => { if (o.isSkinnedMesh && (o.material === built.mats.body || o === built.modelMesh)) outlined.push(o); });
  addOutlines(built.group, outlined, 'creature');
  // The face and the procedural motion ride along with the secondary motion every caller already
  // runs each frame (after the clip has posed the skeleton, so they layer on top of it).
  const face = built.group.userData.face || null;
  const body = procedural(built, spec.scale || 1);
  const secondary = built.secondary;
  built.secondary = (t, speed) => { secondary(t, speed); body.update(t, speed); face?.update(t); };
  return { id, spec, ...built, face, kick: body.kick, lookAt: body.lookAt };
}

export const SPECIES_IDS = Object.keys(ALL);
/** Species that can appear in play (the dev-only concept blockouts excluded): what boot warms. */
export const PLAYABLE_IDS = [...Object.keys(data.species), ...Object.keys(wildData.species)];

/** True once a species has a built design (until then the spawner uses a stand-in). */
export const hasDesign = (id) => Boolean(ALL[id]);

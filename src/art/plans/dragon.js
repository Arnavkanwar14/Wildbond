// The lóng (FINALS-PLAN F3): the Hearth line's finals, Salamagnus and Thermarch. A long body in
// an S-curve that hovers with its head raised, four short eagle-clawed legs, branched antlers,
// long whiskers, a pearl under the jaw and a mane along the spine. Built from the serpent's ideas
// (a chained spine driven by a travelling wave) with legs and a raised head added; this is the
// procedural body and its clips - the Blender build replaces the meshes and binds to these bone
// names, so keep them stable.
//
// spec.size: length, girth, float (hover height of the belly), rise (extra lift at the head),
// arch (the up-and-down wave along the body, m), coil (S-curve sideways, as a fraction of
// length), headSize, eyeSize, leg (leg length).
// spec.parts: antlers (length), whiskers (length), flameMane (flames along the spine), backFins,
// tailFlame (size), pearl (radius). A Blender-built body carries its own whiskers and claws, and
// procedural accents keep drawing over a model, so `whiskers: 0` and `claws: false` turn them off.
import * as THREE from 'three/webgpu';
import {
  V, ellipsoid, solid, paint, addEyes, addFlame, emptyPieces, adder, creatureMaterials,
  defineSkeleton, assemble, rot, pos, clip, tube,
} from '../creatureKit.js';

const SEGS = 12;

export function dragon(spec) {
  const S = spec.size;
  const P = spec.parts || {};
  const { length, girth, headSize } = S;
  const hover = S.float ?? 0.45;
  const rise = S.rise ?? 0.25;
  const coil = S.coil ?? 0.1;
  // The lóng's outline is a wave seen from the SIDE: a sideways S alone is invisible in profile,
  // and the first blockout read as a long animal lying on the grass.
  const arch = S.arch ?? 0.16;
  const leg = S.leg ?? 0.18;

  // The spine, tail (s0, -Z) to neck (s12, +Z): an S sideways, rising toward a raised head.
  const spinePts = [];
  for (let i = 0; i <= SEGS; i += 1) {
    const t = i / SEGS;
    spinePts.push(V(
      Math.sin(t * Math.PI * 2) * coil * length * (1 - t * 0.6),
      hover * (0.85 + 0.15 * t) + rise * Math.pow(t, 3) + arch * Math.sin(t * Math.PI * 2.1 + 0.3) * (1 - 0.4 * t),
      -length * 0.62 + t * length * 0.85,
    ));
  }
  const specs = [{ name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] }];
  let prev = V(0, 0, 0);
  spinePts.forEach((p, i) => {
    specs.push({ name: `s${i}`, parent: i === 0 ? 'root' : `s${i - 1}`, offset: p.clone().sub(prev).toArray() });
    prev = p;
  });
  const neck = spinePts[SEGS];
  const headPos = neck.clone().add(V(0, headSize * 0.55, headSize * 0.9));
  specs.push({ name: 'head', parent: `s${SEGS}`, offset: headPos.clone().sub(neck).toArray(), tail: [0, 0, headSize * 1.6] });
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    // Whiskers, as on the serpent (the Blender pass and the sway in `secondary` use them).
    specs.push({ name: `w${side}0`, parent: 'head', offset: [s * headSize * 0.45, -headSize * 0.35, headSize * 1.15] });
    specs.push({ name: `w${side}1`, parent: `w${side}0`, offset: [s * 0.1, -0.03, -0.1] });
    specs.push({ name: `w${side}2`, parent: `w${side}1`, offset: [s * 0.12, -0.05, -0.18], tail: [s * 0.1, -0.06, -0.2] });
    // Legs: forelegs under the shoulders (s9), hind legs under the hips (s4). Short - a lóng
    // swims through the air, it does not stand on them.
    for (const [name, seg] of [['fore', 9], ['hind', 4]]) {
      const hip = V(s * girth * 0.7, -girth * 0.35, 0);
      specs.push({ name: `${name}${side}`, parent: `s${seg}`, offset: hip.toArray() });
      specs.push({ name: `${name}Paw${side}`, parent: `${name}${side}`, offset: [s * leg * 0.15, -leg, leg * 0.2], tail: [0, -leg * 0.15, leg * 0.35] });
    }
  }
  specs.push({ name: 'pearl', parent: 'head', offset: [0, -headSize * 0.95, headSize * 0.7] });
  const rig = defineSkeleton(specs);
  const W = (n) => new THREE.Vector3().setFromMatrixPosition(rig.bones.get(n).matrixWorld);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);
  const spineNames = Array.from({ length: SEGS + 1 }, (_, i) => `s${i}`);

  // Body: a thin tail tip swelling to a full chest, narrowing slightly into the neck.
  const bodyPts = [...spinePts, headPos.clone().add(V(0, -headSize * 0.15, -headSize * 0.5))];
  const radius = (t) => girth * (0.08 + 0.92 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.55) * (1 - 0.25 * THREE.MathUtils.smoothstep(t, 0.82, 1)));
  add('body', paint(tube(bodyPts, radius, { radial: 16, samples: 64, flatten: 0.9 }), spec.colors, { stripes: P.stripes || 0 }), [...spineNames, 'head'], 3);

  // Head: a long skull and a blunt camel muzzle; grown-up eyes, small and set under the brow.
  const [hx, hy, hz] = P.headShape || [1, 1, 1];
  add('body', paint(ellipsoid(headSize * 0.85 * hx, headSize * 0.7 * hy, headSize * 1.15 * hz, headPos.x, headPos.y, headPos.z), spec.colors), ['head'], 8);
  add('body', paint(ellipsoid(headSize * 0.6, headSize * 0.45, headSize * 0.75, headPos.x, headPos.y - headSize * 0.2, headPos.z + headSize * 0.95), { ...spec.colors, body: spec.colors.belly }), ['head'], 8);
  // A brow ridge over each eye: the stern resting face of a final form.
  for (const s of [-1, 1]) {
    add('body', paint(ellipsoid(headSize * 0.3, headSize * 0.12, headSize * 0.32, headPos.x + s * headSize * 0.4, headPos.y + headSize * 0.42, headPos.z + headSize * 0.45), spec.colors), ['head'], 8);
  }
  addEyes(add, headPos.clone().add(V(0, headSize * 0.25, headSize * 0.62)), headSize * 0.2 * (S.eyeSize || 1), headSize * 0.5, ['head'], { anime: spec.eyes || null });

  // Antlers: a stag's, swept back, with two tines each.
  if (P.antlers) {
    const a = P.antlers;
    for (const s of [-1, 1]) {
      const b = headPos.clone().add(V(s * headSize * 0.4, headSize * 0.6, -headSize * 0.25));
      const main = [b, b.clone().add(V(s * a * 0.15, a * 0.45, -a * 0.25)), b.clone().add(V(s * a * 0.3, a * 0.7, -a * 0.7))];
      add('accent', solid(tube(main, [headSize * 0.12, headSize * 0.08, 0.004], { radial: 8, samples: 14 }), spec.colors.accent), ['head'], 8);
      for (const k of [0.45, 0.75]) {
        const at = main[0].clone().lerp(main[2], k);
        const tine = [at, at.clone().add(V(s * a * 0.05, a * 0.3, a * 0.08))];
        add('accent', solid(tube(tine, [headSize * 0.06, 0.003], { radial: 6, samples: 6 }), spec.colors.accent), ['head'], 8);
      }
    }
  }

  // Whiskers: long, out and down, then trailing back along the body.
  for (const side of P.whiskers === 0 ? [] : ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const base = headPos.clone().add(V(s * headSize * 0.45, -headSize * 0.35, headSize * 1.15));
    const len = P.whiskers || 0.4;
    const pts = [base, base.clone().add(V(s * len * 0.2, -len * 0.12, -len * 0.05)), base.clone().add(V(s * len * 0.4, -len * 0.22, -len * 0.42)), base.clone().add(V(s * len * 0.5, -len * 0.16, -len * 0.95))];
    add('accent', solid(tube(pts, [0.012, 0.01, 0.007, 0.002], { radial: 6, samples: 18 }), spec.colors.accent), [`w${side}0`, `w${side}1`, `w${side}2`], 4);
  }

  // Legs: a short upper leg and a four-clawed eagle foot.
  for (const side of ['L', 'R']) {
    for (const name of ['fore', 'hind']) {
      const top = W(`${name}${side}`);
      const paw = W(`${name}Paw${side}`);
      add('body', paint(tube([top, top.clone().lerp(paw, 0.5).add(V(0, 0, leg * 0.12)), paw], [girth * 0.32, girth * 0.24, girth * 0.2], { radial: 10, samples: 10 }), spec.colors), [`${name}${side}`, `${name}Paw${side}`], 4);
      for (let k = 0; k < (P.claws === false ? 0 : 4); k += 1) {
        const ang = (k - 1.5) * 0.45;
        const claw = new THREE.ConeGeometry(girth * 0.06, girth * 0.32, 6).rotateX(Math.PI / 2 + 0.5).rotateY(ang);
        claw.translate(paw.x + Math.sin(ang) * girth * 0.15, paw.y - girth * 0.08, paw.z + Math.cos(ang) * girth * 0.2);
        add('accent', solid(claw, P.clawColor || spec.colors.belly), [`${name}Paw${side}`], 8);
      }
    }
  }

  // The mane runs the whole spine (Cinderlet's gills, grown up), or blade fins for a water dragon.
  for (let i = 0; i < (P.flameMane || 0); i += 1) {
    // Fullest at the neck and fading toward the tail, every flame streaming back: a mane, not
    // a row of spikes (the even, upright first version read as a stegosaurus).
    const t = 0.2 + (i / Math.max(1, P.flameMane - 1)) * 0.8;
    const seg = Math.round(t * SEGS);
    const at = spinePts[seg].clone().add(V(0, radius(seg / (SEGS + 1)) * 0.8, 0));
    addFlame(add, at, girth * (0.35 + 0.75 * t * t), [`s${seg}`], spec.colors.accent, 1.1);
  }
  for (let i = 0; i < (P.backFins || 0); i += 1) {
    const t = 0.15 + (i / Math.max(1, P.backFins - 1)) * 0.8;
    const seg = Math.round(t * SEGS);
    const p = spinePts[seg];
    const fin = new THREE.ConeGeometry(girth * 0.3, girth * (0.7 + 0.5 * Math.sin(t * Math.PI)), 4);
    fin.scale(0.3, 1, 1);
    fin.rotateX(-0.35);
    fin.translate(p.x, p.y + radius(seg / (SEGS + 1)) * 0.9, p.z);
    add('accent', solid(fin, spec.colors.back), [`s${seg}`], 8);
  }
  if (P.tailFlame) addFlame(add, spinePts[0], P.tailFlame, ['s0'], spec.colors.accent);
  if (P.pearl) {
    const at = W('pearl');
    add('accent', solid(new THREE.SphereGeometry(P.pearl, 16, 12).translate(at.x, at.y, at.z), spec.colors.glow || spec.colors.accent), ['pearl'], 8);
  }

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  // Clips: a wave travels head-ward down the spine, sideways and a little up and down (it
  // swims through the air). Each bone turns by the CHANGE in heading from its parent, as on
  // the serpent, or the rotations accumulate down the chain.
  const KEYS = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const paddle = (d, amp) => ['L', 'R'].flatMap((side, k) => ['fore', 'hind'].map((name, j) =>
    rot(`${name}${side}`, KEYS.map((q) => [q * d, [Math.sin((q + (k + j) * 0.5) * Math.PI * 2) * amp, 0, 0]]))));
  const wave = (name, d, amp, lift, bob, legs) => {
    const heading = (k, i) => Math.sin(k * Math.PI * 2 - i * 0.6) * amp * (0.3 + 0.7 * (1 - i / SEGS));
    const pitch = (k, i) => Math.sin(k * Math.PI * 2 - i * 0.6 + 1.2) * lift * (0.3 + 0.7 * (1 - i / SEGS));
    return clip(name, d, [
      pos('root', [[0, [0, 0, 0]], [d / 2, [0, bob, 0]], [d, [0, 0, 0]]]),
      ...spineNames.map((n, i) => rot(n, KEYS.map((k) => [k * d, [
        i === 0 ? pitch(k, 0) : pitch(k, i) - pitch(k, i - 1),
        i === 0 ? heading(k, 0) : heading(k, i) - heading(k, i - 1),
        0,
      ]]))),
      // The head counter-steers so it keeps looking ahead: the sign of a calm, regal creature.
      rot('head', KEYS.map((k) => [k * d, [-pitch(k, SEGS) * 0.8, -heading(k, SEGS), 0]])),
      ...paddle(d, legs),
    ]);
  };
  const clips = [
    wave('idle', 3.6, 0.12, 0.05, 0.05, 0.12),
    wave('walk', 1.6, 0.26, 0.08, 0.07, 0.35),
    wave('run', 0.9, 0.34, 0.1, 0.09, 0.5),
    // Attack: draw the head back into an S, then lunge.
    clip('attack', 0.8, [
      ...spineNames.map((n, i) => rot(n, [[0, [0, 0, 0]], [0.32, [i > SEGS - 4 ? -0.18 : 0.03, 0, 0]], [0.48, [i > SEGS - 4 ? 0.12 : -0.02, 0, 0]], [0.8, [0, 0, 0]]])),
      pos('root', [[0, [0, 0, 0]], [0.32, [0, 0.06, -0.22]], [0.48, [0, -0.02, 0.4]], [0.8, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.32, [-0.45, 0, 0]], [0.48, [0.4, 0, 0]], [0.8, [0, 0, 0]]]),
    ]),
    clip('hit', 0.5, [
      pos('root', [[0, [0, 0, 0]], [0.14, [0, 0.05, -0.2]], [0.5, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.14, [-0.55, 0.3, 0]], [0.5, [0, 0, 0]]]),
      ...spineNames.slice(-4).map((n) => rot(n, [[0, [0, 0, 0]], [0.14, [-0.1, 0, 0]], [0.5, [0, 0, 0]]])),
    ]),
    clip('faint', 1.3, [
      pos('root', [[0, [0, 0, 0]], [1.3, [0, -hover + girth * 0.9, 0]]]),
      rot('head', [[0, [0, 0, 0]], [1.3, [0.6, 0.4, 0.5]]]),
      ...spineNames.map((n, i) => rot(n, [[0, [0, 0, 0]], [1.3, [-(rise / length) * 0.35 * (i / SEGS), (i % 2 ? 1 : -1) * 0.1, 0]]])),
    ]),
  ];

  const wL = [0, 1, 2].map((i) => rig.bones.get(`wL${i}`));
  const wR = [0, 1, 2].map((i) => rig.bones.get(`wR${i}`));
  const pearl = rig.bones.get('pearl');
  return {
    group, clips, bones: rig.bones, mats,
    height: hover + rise + headSize * 2.4,
    secondary(time, speed) {
      wL.forEach((b, i) => { b.rotation.set(Math.sin(time * 1.6 + i) * 0.14, Math.sin(time * 1.2 + i * 0.8) * 0.2 - speed * 0.06 * i, 0); });
      wR.forEach((b, i) => { b.rotation.set(Math.sin(time * 1.5 + i + 1) * 0.14, -Math.sin(time * 1.3 + i * 0.8) * 0.2 + speed * 0.06 * i, 0); });
      if (pearl) pearl.position.y = -headSize * 0.95 + Math.sin(time * 2) * headSize * 0.04;
    },
  };
}

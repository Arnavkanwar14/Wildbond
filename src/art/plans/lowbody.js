// Low-slung creatures with sprawled legs: the basalt lizard, the river salamander, the lily
// frog, the thorn hedgehog and the rock-shelled goat beetle. One rig; parts and gait
// parameters make each one its own animal.
import * as THREE from 'three/webgpu';
import {
  V, ellipsoid, solid, paint, addEyes, emptyPieces, adder, creatureMaterials, aim, addFlame,
  defineSkeleton, assemble, rot, pos, clip, tube,
} from '../creatureKit.js';

function seeded(seed) {
  let t = seed >>> 0 || 1;
  return () => { t = (t * 16807) % 2147483647; return t / 2147483647; };
}

export function lowbody(spec) {
  const S = spec.size;
  const P = spec.parts || {};
  const H = S.hip;
  const L = S.length;
  const G = S.girth;
  const HS = S.headSize;
  const frog = !!P.frogLegs;
  const sprawl = S.sprawl ?? G * 0.8;
  const lg = S.legGirth ?? G * 0.3;
  const rng = seeded(spec.name.length * 977 + Math.round(L * 1000));
  const shoulderY = H + G * 0.15;

  const specs = [
    { name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] },
    { name: 'hips', parent: 'root', offset: [0, H + G * 0.35, -L * 0.3] },
    // `chestLift` raises the front half: head held up, curious, instead of flat to the ground.
    { name: 'chest', parent: 'hips', offset: [0, (frog ? G * 0.3 : 0.01) + (P.chestLift || 0), L * 0.58] },
    { name: 'head', parent: 'chest', offset: [0, HS * 0.25 + (frog ? G * 0.05 : 0), G * 0.55 + HS * 0.5], tail: [0, 0, HS * 1.2] },
    { name: 'jaw', parent: 'head', offset: [0, -HS * 0.38, HS * 0.15], tail: [0, -HS * 0.05, HS * 0.8] },
  ];
  const tailSegs = S.tail > 0.2 ? 3 : S.tail > 0 ? 1 : 0;
  for (let i = 0; i < tailSegs; i += 1) {
    specs.push({
      name: `tail${i}`,
      parent: i ? `tail${i - 1}` : 'hips',
      offset: i ? [0, 0, -S.tail / tailSegs] : [0, -G * 0.1, -G * 0.85],
      tail: i === tailSegs - 1 ? [0, 0, -S.tail / tailSegs] : undefined,
    });
  }
  const drop = shoulderY - S.leg * 0.05;
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    for (const [pre, parent, zOff, big] of [['f', 'chest', G * 0.15, 1], ['b', 'hips', -G * 0.05, frog ? 1.5 : 1]]) {
      const bent = frog && pre === 'b';
      specs.push({ name: `${pre}up${side}`, parent, offset: [s * G * 0.72, -(parent === 'chest' && frog ? G * 0.55 : G * 0.2), zOff] });
      specs.push({ name: `${pre}lo${side}`, parent: `${pre}up${side}`, offset: [s * sprawl * big * 0.8, -drop * 0.4, bent ? G * 0.45 : 0.02] });
      specs.push({ name: `${pre}ft${side}`, parent: `${pre}lo${side}`, offset: [s * sprawl * 0.25, -drop * 0.6 + (bent ? G * 0.2 : 0), bent ? -G * 0.55 : 0.02], tail: [s * 0.01, -0.01, S.leg * 0.5] });
    }
  }
  const rig = defineSkeleton(specs);
  const W = (n) => new THREE.Vector3().setFromMatrixPosition(rig.bones.get(n).matrixWorld);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);

  // Body.
  const hips = W('hips');
  const chest = W('chest');
  const rump = hips.clone().add(V(0, -G * 0.05, -G * 0.75));
  const mid = hips.clone().lerp(chest, 0.5).add(V(0, frog ? G * 0.15 : G * 0.05, 0));
  const neck = chest.clone().lerp(W('head'), 0.5);
  add('body', paint(tube([rump, hips, mid, chest, neck], [G * 0.5, G * 0.9, G * (frog ? 1.15 : 1), G * 0.95, G * 0.62], { radial: 18, samples: 26, flatten: frog ? 1 : 0.8 }), spec.colors),
    ['hips', 'chest', 'head'], 3);

  // Head, snout or wide mouth, jaw, eyes.
  const headC = W('head').add(V(0, 0, HS * 0.35));
  // `headShape` [x, y, z] scales the skull: adults are broader, flatter and longer than babies.
  const [hx, hy, hz] = P.headShape || [1, 1, 1];
  add('body', paint(ellipsoid(HS * (frog ? 1.15 : 1) * hx, HS * 0.78 * hy, HS * 1.02 * hz, headC.x, headC.y, headC.z), spec.colors), ['head', 'chest'], 6);
  if (frog) {
    add('body', paint(ellipsoid(HS * 1.05, HS * 0.42, HS * 0.72, headC.x, headC.y - HS * 0.22, headC.z + HS * 0.5), { ...spec.colors, body: spec.colors.belly }), ['head'], 8);
  } else {
    add('body', paint(ellipsoid(HS * 0.62, HS * 0.46, HS * 0.8, headC.x, headC.y - HS * 0.08, headC.z + HS * 0.85), spec.colors), ['head'], 8);
  }
  if (P.jaw) {
    const j = W('jaw').add(V(0, 0, HS * 0.5));
    add('body', paint(ellipsoid(HS * 0.56, HS * 0.2, HS * 0.8, j.x, j.y, j.z), { ...spec.colors, body: spec.colors.belly }), ['jaw'], 8);
    for (let k = 0; k < 4; k += 1) {
      for (const s of [-1, 1]) {
        const tooth = new THREE.ConeGeometry(HS * 0.045, HS * 0.14, 5);
        tooth.translate(j.x + s * HS * (0.18 + k * 0.08), j.y + HS * 0.14, j.z + HS * (0.55 - k * 0.12));
        add('accent', solid(tooth, '#efe3cf'), ['jaw'], 8);
      }
    }
  }
  if (frog) addEyes(add, headC.clone().add(V(0, HS * 0.62, HS * 0.1)), HS * 0.3 * (S.eyeSize || 1), HS * 0.55, ['head']);
  // Eyes follow the head shape, so a broader, longer adult skull does not swallow them.
  else addEyes(add, headC.clone().add(V(0, HS * (P.eyeUp || 0.26) * hy, HS * 0.62 * hz)), HS * 0.24 * (S.eyeSize || 1), HS * (P.eyeSpread || 0.5) * hx, ['head'], { anime: spec.eyes || null });

  // Tail: tapering, or a flattened paddle for a swimmer.
  if (tailSegs) {
    const pts = [hips.clone().add(V(0, -G * 0.05, -G * 0.4)), ...Array.from({ length: tailSegs }, (_, i) => W(`tail${i}`)), W(`tail${tailSegs - 1}`).add(V(0, 0, -S.tail / tailSegs))];
    const n = pts.length;
    // `tailTip` keeps the end round (a share of girth) instead of tapering to a needle.
    const radii = pts.map((_, i) => G * (P.paddleTail ? 0.55 : 0.5) * (1 - i / (n - 1)) + 0.006 + G * (P.tailTip || 0) * (i / (n - 1)));
    add('body', paint(tube(pts, radii, { radial: 12, samples: 22, flatten: P.paddleTail ? 0.32 : 0.9 }), spec.colors, { stripes: P.tailBands || 0 }),
      ['hips', ...Array.from({ length: tailSegs }, (_, i) => `tail${i}`)], 4);
  }

  // Sprawled legs with wide feet.
  for (const side of ['L', 'R']) {
    for (const pre of ['f', 'b']) {
      const big = frog && pre === 'b' ? 1.55 : 1;
      const up = `${pre}up${side}`;
      const lo = `${pre}lo${side}`;
      const ft = `${pre}ft${side}`;
      // The leg always reaches the foot pad on the ground: a raised chest lifts the bones, and
      // the leg used to end in mid-air above a foot left on the grass.
      const f = W(ft);
      const ground = V(f.x, lg * 0.45, f.z + lg * 0.3);
      const pts = [W(up).add(V(0, G * 0.3, 0)), W(up), W(lo), f.y > lg * 0.9 ? f.clone().lerp(ground, 0.5) : f, ground];
      add('body', paint(tube(pts, [lg * 1.3 * big, lg * big, lg * 0.8 * big, lg * 0.7, lg * 0.66], { radial: 10, samples: 16 }), spec.colors, { backAmount: 0.35 }), [up, lo, ft, pre === 'f' ? 'chest' : 'hips'], 4);
      add('body', paint(ellipsoid(lg * 1.4, lg * 0.42, lg * 1.7, f.x, lg * 0.4, f.z + lg * 0.9, 12), { ...spec.colors, body: spec.colors.back }, { backAmount: 0.2 }), [ft], 8);
      if (P.toes) {
        // Stubby round toes fanned at the front of each foot.
        for (let k = 0; k < P.toes; k += 1) {
          const a = (k / Math.max(1, P.toes - 1) - 0.5) * 1.3;
          add('body', solid(ellipsoid(lg * 0.42, lg * 0.36, lg * 0.5, f.x + Math.sin(a) * lg * 1.35, lg * 0.36, f.z + lg * 0.9 + Math.cos(a) * lg * 1.55, 10), spec.colors.belly), [ft], 8);
        }
      }
    }
  }

  // --- species parts ---
  const along = (t) => rump.clone().lerp(neck, t);
  if (P.quills) {
    for (let k = 0; k < P.quills; k += 1) {
      const t = 0.08 + 0.84 * ((k * 0.61803) % 1);
      const a = (((k * 0.38197) % 1) - 0.5) * 2.5;
      const dir = V(Math.sin(a), Math.cos(a) * 0.95, -0.45).normalize();
      const at = along(t).add(V(Math.sin(a) * G * 0.85, Math.cos(a) * G * 0.8, 0));
      const q = new THREE.ConeGeometry(G * 0.06, G * (0.45 + rng() * 0.25), 5);
      q.translate(0, G * 0.25, 0);
      aim(q, dir, at);
      add('accent', solid(q, k % 3 ? spec.colors.accent : spec.colors.back, 0.3, rng), [t < 0.5 ? 'hips' : 'chest'], 6);
    }
    for (let k = 0; k < (P.berries || 0); k += 1) {
      const t = 0.2 + rng() * 0.6;
      const a = (rng() - 0.5) * 2;
      const at = along(t).add(V(Math.sin(a) * G * 1.02, Math.cos(a) * G * 0.95, 0));
      add('accent', solid(ellipsoid(G * 0.09, G * 0.09, G * 0.09, at.x, at.y, at.z, 10), spec.colors.berry || '#c8324a'), [t < 0.5 ? 'hips' : 'chest'], 8);
    }
  }
  if (P.gills) {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const gill = ellipsoid(HS * 0.08, HS * 0.32, HS * 0.05, 0, HS * 0.28, 0, 10);
        gill.rotateZ(-s * (0.7 + i * 0.35));
        gill.rotateY(s * 0.4);
        gill.translate(headC.x + s * HS * 0.72, headC.y + HS * (0.05 + (i - 1) * 0.18), headC.z - HS * 0.35);
        add('accent', solid(gill, spec.colors.accent), ['head'], 8);
      }
    }
  }
  if (P.speckles) {
    for (let k = 0; k < P.speckles; k += 1) {
      const t = rng();
      const a = (rng() - 0.5) * 1.8;
      const at = along(t).add(V(Math.sin(a) * G * 0.8 * (frog ? 1.1 : 1), Math.cos(a) * G * 0.72, 0));
      add('body', solid(ellipsoid(G * 0.08, G * 0.03, G * 0.08, at.x, at.y, at.z, 8), spec.colors.speckle), [t < 0.5 ? 'hips' : 'chest'], 8);
    }
  }
  if (P.lilyPad) {
    const pad = new THREE.CircleGeometry(HS * 1.2, 22, 0.35, Math.PI * 2 - 0.7);
    pad.rotateX(-Math.PI / 2);
    pad.rotateZ(0.15);
    const at = headC.clone().add(V(HS * 0.1, HS * 0.86, -HS * 0.25));
    pad.translate(at.x, at.y, at.z);
    add('body', solid(pad, spec.colors.pad), ['head'], 8);
    if (P.flower) {
      const fc = at.clone().add(V(-HS * 0.3, HS * 0.06, HS * 0.2));
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        const petal = ellipsoid(HS * 0.2, HS * 0.06, HS * 0.1, 0, 0, 0, 10);
        petal.translate(HS * 0.18, 0, 0);
        petal.rotateZ(0.5);
        petal.rotateY(a);
        petal.translate(fc.x, fc.y, fc.z);
        add('accent', solid(petal, spec.colors.accent), ['head'], 8);
      }
      add('accent', solid(ellipsoid(HS * 0.08, HS * 0.06, HS * 0.08, fc.x, fc.y + HS * 0.05, fc.z, 10), '#ffd25a'), ['head'], 8);
    }
  }
  if (P.shellPlates) {
    for (let k = 0; k < P.shellPlates; k += 1) {
      const t = 0.15 + (k / Math.max(1, P.shellPlates - 1)) * 0.7;
      const side = k % 2 ? 1 : -1;
      const plate = new THREE.DodecahedronGeometry(G * (0.38 + rng() * 0.08), 0);
      plate.scale(1, 0.45, 1.15);
      plate.rotateY(rng() * Math.PI);
      const at = along(t).add(V(side * G * 0.28, G * 0.82, 0));
      plate.translate(at.x, at.y, at.z);
      add('accent', solid(plate, spec.colors.shell, 0.4, rng), [t < 0.5 ? 'hips' : 'chest'], 6);
    }
  }
  if (P.horns) {
    for (const s of [-1, 1]) {
      const b0 = headC.clone().add(V(s * HS * 0.42, HS * 0.55, -HS * 0.1));
      const pts = [b0, b0.clone().add(V(s * HS * 0.3, HS * 0.55, -HS * 0.3)), b0.clone().add(V(s * HS * 0.85, HS * 0.45, -HS * 0.85)), b0.clone().add(V(s * HS * 0.95, -HS * 0.1, -HS * 0.6))];
      add('accent', solid(tube(pts, [HS * 0.15, HS * 0.11, HS * 0.07, HS * 0.02], { radial: 8, samples: 16 }), spec.colors.accent), ['head'], 8);
    }
  }
  if (P.crest) {
    for (let k = 0; k < P.crest; k += 1) {
      const t = k / Math.max(1, P.crest - 1);
      const at = along(0.05 + t * 0.9).add(V(0, G * 0.78, 0));
      const spike = new THREE.ConeGeometry(G * 0.12, G * 0.55 * (0.6 + 0.4 * Math.sin(t * Math.PI)), 4);
      spike.scale(0.35, 1, 1);
      spike.translate(at.x, at.y + G * 0.2, at.z);
      add('accent', solid(spike, spec.colors.back), [t < 0.5 ? 'hips' : 'chest'], 6);
    }
  }
  if (P.emberGills) {
    // Axolotl fronds sweeping back from behind the cheeks, each ending in a glowing ember: a
    // small crown of flame that reads from any side.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const base = headC.clone().add(V(s * HS * 0.8, HS * (0.3 - i * 0.24), -HS * 0.12));
        const len = HS * P.emberGills * (1 - Math.abs(i - 1) * 0.18);
        const dir = V(s * 1.0, 0.6 - i * 0.4, -0.22).normalize();   // outward, so they frame the face
        const mid = base.clone().addScaledVector(dir, len * 0.55).add(V(0, len * 0.12, 0));
        const tip = base.clone().addScaledVector(dir, len).add(V(0, len * 0.28, 0));
        add('accent', solid(tube([base, mid, tip], [HS * 0.09, HS * 0.075, HS * 0.05], { radial: 8, samples: 10 }), spec.colors.back), ['head'], 8);
        // `gillFlames`: each frond ends in a real flame instead of a glowing bead.
        if (P.gillFlames) addFlame(add, tip, HS * P.gillFlames * (1 - Math.abs(i - 1) * 0.2), ['head'], spec.colors.accent, 0.6);
        else add('glow', solid(ellipsoid(HS * 0.1, HS * 0.13, HS * 0.1, tip.x, tip.y + HS * 0.03, tip.z, 10), spec.colors.accent), ['head'], 8);
      }
    }
  }
  if (P.backFlames) {
    // A ridge of flames (or steam plumes) running down the spine: the adult's crest.
    for (let k = 0; k < P.backFlames; k += 1) {
      const t = k / Math.max(1, P.backFlames - 1);
      const at = along(0.12 + t * 0.8).add(V(0, G * 0.85, 0));
      addFlame(add, at, G * (0.55 + 0.35 * Math.sin(t * Math.PI)) * (P.backFlameSize || 1), [t < 0.5 ? 'hips' : 'chest'], spec.colors.accent, 0.7);
    }
  }
  if (P.coals) {
    // A ridge of glowing coals down the back, each set in a dark cup: the kettle, humming.
    for (let k = 0; k < P.coals; k += 1) {
      const t = k / Math.max(1, P.coals - 1);
      const at = along(0.1 + t * 0.8).add(V(0, G * 0.82, 0));
      const r = G * (0.2 + 0.12 * Math.sin(t * Math.PI)) * (P.coalSize || 1);
      add('accent', solid(ellipsoid(r * 1.25, r * 0.55, r * 1.25, at.x, at.y, at.z, 10), spec.colors.back), [t < 0.5 ? 'hips' : 'chest'], 8);
      add('glow', solid(ellipsoid(r, r * 0.7, r, at.x, at.y + r * 0.35, at.z, 10), spec.colors.accent), [t < 0.5 ? 'hips' : 'chest'], 8);
    }
  }
  if (P.tailFlame && tailSegs) addFlame(add, W(`tail${tailSegs - 1}`).add(V(0, 0, -S.tail / tailSegs)), P.tailFlame, [`tail${tailSegs - 1}`], spec.colors.accent);
  if (P.magma) {
    for (let k = 0; k < 10; k += 1) {
      const t = 0.1 + rng() * 0.8;
      const s = k % 2 ? 1 : -1;
      const at = along(t).add(V(s * G * 0.78, G * (0.1 + rng() * 0.35), 0));
      const crack = ellipsoid(G * 0.02, G * 0.05, G * (0.18 + rng() * 0.15), 0, 0, 0, 8);
      crack.rotateX(rng() - 0.5);
      crack.translate(at.x, at.y, at.z);
      add('glow', solid(crack, '#ffffff'), [t < 0.5 ? 'hips' : 'chest'], 8);
    }
  }

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  // --- clips ---
  const tailNames = Array.from({ length: tailSegs }, (_, i) => `tail${i}`);
  const legs = (d, sweep, lift) => ['L', 'R'].flatMap((side) => {
    const s = side === 'L' ? 1 : -1;
    const keys = (phase, sign) => [0, 0.25, 0.5, 0.75, 1].map((k) => {
      const c = Math.cos((k + phase) * Math.PI * 2);
      return [k * d, [0, sweep * Math.sin((k + phase) * Math.PI * 2) * sign, s * lift * Math.max(0, c)]];
    });
    const phaseF = side === 'L' ? 0 : 0.5;
    const phaseB = side === 'L' ? 0.5 : 0;
    return [rot(`fup${side}`, keys(phaseF, -s)), rot(`bup${side}`, keys(phaseB, -s))];
  });
  const sway = (d, amp) => [
    rot('hips', [[0, [0, amp, 0]], [d / 2, [0, -amp, 0]], [d, [0, amp, 0]]]),
    rot('chest', [[0, [0, -amp * 1.6, 0]], [d / 2, [0, amp * 1.6, 0]], [d, [0, -amp * 1.6, 0]]]),
    ...tailNames.map((n) => rot(n, [[0, [0, -amp * 0.7, 0]], [d / 2, [0, amp * 0.7, 0]], [d, [0, -amp * 0.7, 0]]])),
  ];
  const hop = (d, height) => [
    pos('root', [[0, [0, 0, 0]], [d * 0.45, [0, height, 0]], [d * 0.8, [0, 0, 0]], [d, [0, 0, 0]]]),
    ...['L', 'R'].flatMap((side) => [
      rot(`bup${side}`, [[0, [0.3, 0, 0]], [d * 0.3, [-0.6, 0, 0]], [d * 0.8, [0.3, 0, 0]], [d, [0.3, 0, 0]]]),
      rot(`fup${side}`, [[0, [0, 0, 0]], [d * 0.45, [-0.35, 0, 0]], [d, [0, 0, 0]]]),
    ]),
  ];
  const clips = [
    clip('idle', 3.0, [
      pos('hips', [[0, [0, H + G * 0.35, -L * 0.3]], [1.5, [0, H + G * 0.33, -L * 0.3]], [3.0, [0, H + G * 0.35, -L * 0.3]]]),
      rot('head', [[0, [0.05, 0.25, 0]], [1.3, [-0.05, -0.2, 0.04]], [3.0, [0.05, 0.25, 0]]]),
      ...tailNames.map((n, i) => rot(n, [[0, [0, 0.08, 0]], [1.5, [0, -0.08 - i * 0.02, 0]], [3.0, [0, 0.08, 0]]])),
    ]),
    clip('walk', frog ? 0.7 : 0.9, frog ? hop(0.7, G * 0.8) : [...legs(0.9, 0.45, 0.35), ...sway(0.9, 0.1)]),
    clip('run', frog ? 0.5 : 0.55, frog ? hop(0.5, G * 1.3) : [...legs(0.55, 0.7, 0.5), ...sway(0.55, 0.16)]),
    clip('attack', 0.7, [
      pos('root', [[0, [0, 0, 0]], [0.25, [0, 0, -0.1]], [0.42, [0, frog ? G * 0.6 : 0.02, 0.3]], [0.7, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.25, [-0.3, 0, 0]], [0.42, [0.4, 0, 0]], [0.7, [0, 0, 0]]]),
      rot('jaw', [[0, [0, 0, 0]], [0.3, [0.7, 0, 0]], [0.45, [0, 0, 0]], [0.7, [0, 0, 0]]]),
    ]),
    clip('hit', 0.45, [
      pos('root', [[0, [0, 0, 0]], [0.12, [0, 0.02, -0.14]], [0.45, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.12, [-0.45, 0.3, 0]], [0.45, [0, 0, 0]]]),
    ]),
    clip('faint', 1.0, [
      rot('root', [[0, [0, 0, 0]], [1.0, [0, 0, 1.4]]]),
      pos('root', [[0, [0, 0, 0]], [1.0, [0, G * 0.6, 0]]]),
    ]),
  ];

  const tails = tailNames.map((n) => rig.bones.get(n));
  return {
    group, clips, bones: rig.bones, mats,
    height: H + G * 1.7 + HS + (P.lilyPad ? HS * 0.5 : 0),
    secondary(t, speed) {
      tails.forEach((b, i) => { b.rotation.y += Math.sin(t * 2.2 + i * 0.8) * 0.004 * (1 + speed); });
    },
  };
}

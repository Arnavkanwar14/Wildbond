// Moths: Emberfly (a lantern moth that glows at dusk) and Hollowmoth (torn wings of shadow).
// They never land. The body hovers and bobs; the wings are driven procedurally in
// `secondary`, so the flap rate can follow speed instead of a fixed loop.
import * as THREE from 'three/webgpu';
import {
  V, ellipsoid, solid, paint, addEyes, emptyPieces, adder, creatureMaterials,
  defineSkeleton, assemble, rot, pos, clip, tube,
} from '../creatureKit.js';

/** A wing outline in its own plane: x runs out from the body, y runs forward. */
function wingGeometry({ span, chord, torn, hind, colors, side, rng }) {
  const s = new THREE.Shape();
  if (hind) {
    s.moveTo(0, 0);
    s.bezierCurveTo(span * 0.4, chord * 0.2, span * 0.95, chord * 0.05, span * 0.9, -chord * 0.45);
    s.bezierCurveTo(span * 0.8, -chord * 0.9, span * 0.25, -chord * 0.85, 0, 0);
  } else {
    s.moveTo(0, 0);
    s.bezierCurveTo(span * 0.35, chord * 0.9, span * 0.8, chord * 0.95, span, chord * 0.55);
    s.bezierCurveTo(span * 1.02, chord * 0.2, span * 0.85, -chord * 0.35, span * 0.55, -chord * 0.4);
    s.bezierCurveTo(span * 0.3, -chord * 0.35, span * 0.1, -chord * 0.15, 0, 0);
  }
  const geo = new THREE.ShapeGeometry(s, 16);
  const p = geo.attributes.position;
  const base = new THREE.Color(colors.wing);
  const spot = new THREE.Color(colors.wingSpot);
  const edge = new THREE.Color(colors.back);
  const out = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const spotX = span * (hind ? 0.5 : 0.62);
  const spotY = chord * (hind ? -0.4 : 0.25);
  for (let i = 0; i < p.count; i += 1) {
    let x = p.getX(i);
    let y = p.getY(i);
    const r = Math.hypot(x, y) / span;
    if (torn && r > 0.7) {
      // Ragged margins: pull some of the outer edge inward.
      const a = Math.atan2(y, x);
      const bite = Math.max(0, Math.sin(a * 9 + rng() * 0.3)) * 0.22 * (r - 0.7) / 0.3;
      x *= 1 - bite; y *= 1 - bite;
    }
    const d = Math.hypot(x - spotX, y - spotY) / (span * 0.2);
    c.copy(base).lerp(edge, THREE.MathUtils.smoothstep(r, 0.65, 1.0) * 0.8);
    c.lerp(edge, THREE.MathUtils.smoothstep(d, 1.4, 1.0) * THREE.MathUtils.smoothstep(d, 0.8, 1.1) * 0.9);
    c.lerp(spot, THREE.MathUtils.smoothstep(d, 0.85, 0.0));
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
    // Into 3D: flat in XZ, out along +X for the left wing, mirrored for the right.
    p.setXYZ(i, x * side, 0, y);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  geo.computeVertexNormals();
  return geo;
}

export function moth(spec) {
  const S = spec.size;
  const P = spec.parts || {};
  const b = S.body;
  const hover = S.hover;
  const rng = (() => { let t = 1234; return () => { t = (t * 16807) % 2147483647; return t / 2147483647; }; })();

  const specs = [
    { name: 'root', parent: null, offset: [0, 0, 0], tail: [0, 0.05, 0] },
    { name: 'body', parent: 'root', offset: [0, hover, 0] },
    { name: 'head', parent: 'body', offset: [0, b * 0.15, b * 0.85], tail: [0, 0, b * 0.5] },
    { name: 'abd0', parent: 'body', offset: [0, -b * 0.05, -b * 0.55] },
    { name: 'abd1', parent: 'abd0', offset: [0, -b * 0.12, -b * 0.8], tail: [0, -b * 0.1, -b * 0.7] },
  ];
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    specs.push({ name: `wingF${side}`, parent: 'body', offset: [s * b * 0.4, b * 0.35, b * 0.15], tail: [s * S.wingSpan * 0.5, 0, 0] });
    specs.push({ name: `wingH${side}`, parent: 'body', offset: [s * b * 0.35, b * 0.2, -b * 0.25], tail: [s * S.wingSpan * 0.35, 0, -b * 0.3] });
    specs.push({ name: `ant${side}0`, parent: 'head', offset: [s * b * 0.22, b * 0.35, b * 0.3] });
    specs.push({ name: `ant${side}1`, parent: `ant${side}0`, offset: [s * b * 0.25, b * 0.55, b * 0.35], tail: [s * b * 0.2, b * 0.3, b * 0.3] });
  }
  const rig = defineSkeleton(specs);
  const W = (n) => new THREE.Vector3().setFromMatrixPosition(rig.bones.get(n).matrixWorld);
  const pieces = emptyPieces();
  const add = adder(rig, pieces);

  // Thorax, a furry collar, and the striped abdomen.
  const bodyC = W('body');
  add('body', paint(ellipsoid(b * 0.55, b * 0.5, b * 0.62, bodyC.x, bodyC.y, bodyC.z), spec.colors), ['body'], 8);
  add('body', paint(ellipsoid(b * 0.62, b * 0.42, b * 0.3, bodyC.x, bodyC.y + b * 0.05, bodyC.z + b * 0.45), { ...spec.colors, body: spec.colors.belly }), ['body', 'head'], 6);
  const abdPts = [bodyC.clone().add(V(0, 0, -b * 0.3)), W('abd0'), W('abd1'), W('abd1').add(V(0, -b * 0.1, -b * 0.7))];
  add('body', paint(tube(abdPts, [b * 0.42, b * 0.48, b * 0.36, b * 0.06], { radial: 12, samples: 18 }), spec.colors, { stripes: 4 }), ['body', 'abd0', 'abd1'], 4);
  if (P.lantern) {
    const tip = W('abd1').add(V(0, -b * 0.08, -b * 0.62));
    add('glow', solid(ellipsoid(b * 0.24, b * 0.22, b * 0.3, tip.x, tip.y, tip.z, 14), '#ffffff'), ['abd1'], 8);
  }

  // Head, big eyes, feathered antennae.
  const headC = W('head').add(V(0, 0, b * 0.15));
  add('body', paint(ellipsoid(b * 0.42, b * 0.4, b * 0.4, headC.x, headC.y, headC.z), spec.colors), ['head'], 8);
  addEyes(add, headC.clone().add(V(0, b * 0.08, b * 0.22)), b * 0.2 * (S.eyeSize || 1), b * 0.26, ['head']);
  for (const side of ['L', 'R']) {
    const pts = [W(`ant${side}0`), W(`ant${side}1`), W(`ant${side}1`).add(V((side === 'L' ? 1 : -1) * b * 0.2, b * 0.3, b * 0.3))];
    add('accent', solid(tube(pts, [b * 0.03, b * 0.025, b * 0.01], { radial: 6, samples: 10 }), spec.colors.back), [`ant${side}0`, `ant${side}1`], 6);
    for (let k = 0; k < 5; k += 1) {
      const t = 0.25 + k * 0.15;
      const at = pts[0].clone().lerp(pts[2], t);
      add('accent', solid(ellipsoid(b * 0.09, b * 0.02, b * 0.05, at.x, at.y, at.z, 8), spec.colors.belly), [`ant${side}1`], 6);
    }
  }

  // Wings.
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const fw = wingGeometry({ span: S.wingSpan * 0.5, chord: S.wingSpan * 0.3, torn: P.torn, hind: false, colors: spec.colors, side: s, rng });
    const fa = W(`wingF${side}`);
    fw.translate(fa.x, fa.y, fa.z);
    add('wing', fw, [`wingF${side}`], 10);
    const hw = wingGeometry({ span: S.wingSpan * 0.34, chord: S.wingSpan * 0.26, torn: P.torn, hind: true, colors: spec.colors, side: s, rng });
    const ha = W(`wingH${side}`);
    hw.translate(ha.x, ha.y - b * 0.03, ha.z);
    add('wing', hw, [`wingH${side}`], 10);
  }

  const mats = creatureMaterials(spec);
  const { group } = assemble(rig, pieces, mats);

  const clips = [
    clip('idle', 2.2, [
      pos('body', [[0, [0, hover, 0]], [1.1, [0, hover + 0.06, 0]], [2.2, [0, hover, 0]]]),
      rot('body', [[0, [0.05, 0, 0.04]], [1.1, [-0.03, 0.1, -0.04]], [2.2, [0.05, 0, 0.04]]]),
    ]),
    clip('walk', 1.0, [
      pos('body', [[0, [0, hover, 0]], [0.5, [0, hover + 0.08, 0]], [1.0, [0, hover, 0]]]),
      rot('body', [[0, [0.28, 0, 0.06]], [0.5, [0.24, 0, -0.06]], [1.0, [0.28, 0, 0.06]]]),
    ]),
    clip('attack', 0.7, [
      pos('body', [[0, [0, hover, 0]], [0.25, [0, hover + 0.25, -0.15]], [0.42, [0, hover - 0.2, 0.45]], [0.7, [0, hover, 0]]]),
      rot('body', [[0, [0, 0, 0]], [0.25, [-0.4, 0, 0]], [0.42, [0.7, 0, 0]], [0.7, [0, 0, 0]]]),
    ]),
    clip('hit', 0.45, [
      pos('body', [[0, [0, hover, 0]], [0.12, [0, hover + 0.1, -0.2]], [0.45, [0, hover, 0]]]),
      rot('body', [[0, [0, 0, 0]], [0.12, [-0.5, 0.2, 0.6]], [0.45, [0, 0, 0]]]),
    ]),
    clip('faint', 1.2, [
      pos('body', [[0, [0, hover, 0]], [1.2, [0, b * 0.5, 0]]]),
      rot('body', [[0, [0, 0, 0]], [1.2, [0.2, 0.8, 1.3]]]),
    ]),
  ];

  const wings = ['L', 'R'].map((side) => ({ f: rig.bones.get(`wingF${side}`), h: rig.bones.get(`wingH${side}`), s: side === 'L' ? 1 : -1 }));
  const antennae = ['L', 'R'].map((side) => rig.bones.get(`ant${side}1`));
  return {
    group, clips, bones: rig.bones, mats,
    height: hover + b * 1.2,
    secondary(t, speed) {
      const rate = (S.flapRate || 16) + speed * 1.5;
      const flap = Math.sin(t * rate);
      for (const w of wings) {
        w.f.rotation.set(0, -w.s * 0.12, w.s * (flap * 0.75 + 0.15));
        w.h.rotation.set(0, -w.s * 0.2, w.s * (Math.sin(t * rate - 0.6) * 0.6 + 0.1));
      }
      antennae.forEach((a, i) => { a.rotation.set(Math.sin(t * 2.3 + i) * 0.15, 0, Math.sin(t * 1.7 + i) * 0.1); });
    },
  };
}

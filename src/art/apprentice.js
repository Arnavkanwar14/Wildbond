// The warden's apprentice: a lined travelling jacket with the hood down, a readable face and
// hair (POLISH-PLAN P3), a trailing scarf, and the seal lantern at the hip.
//
// Built in bind pose facing +Z. Smooth-skinned (see skeleton.js). The scarf and lantern
// bones are left out of every clip on purpose - Player drives them with secondary motion,
// so they swing from the character's actual movement instead of repeating a loop.
import * as THREE from 'three/webgpu';
import { uniform, color, float, materialColor, vec4, vec3, normalize, positionView, normalView, dot, clamp, pow } from 'three/tsl';
import { stylize, brush, bindPosition, bindNormal, addOutlines } from '../render/stylized.js';
import { defineSkeleton, skin, part, assemble, rot, pos, clip, swing } from './skeleton.js';
import look from '../../data/apprentice.json';

const B = (name, parent, offset, tail) => ({ name, parent, offset, tail });

const SPECS = [
  B('root', null, [0, 0, 0], [0, 0.1, 0]),
  B('hips', 'root', [0, 0.92, 0]),
  B('spine', 'hips', [0, 0.13, 0]),
  B('chest', 'spine', [0, 0.2, 0]),
  B('neck', 'chest', [0, 0.21, 0]),
  B('head', 'neck', [0, 0.08, 0], [0, 0.24, 0]),
  B('upperArmL', 'chest', [0.19, 0.16, 0]), B('forearmL', 'upperArmL', [0, -0.28, 0]), B('handL', 'forearmL', [0, -0.25, 0], [0, -0.1, 0]),
  B('upperArmR', 'chest', [-0.19, 0.16, 0]), B('forearmR', 'upperArmR', [0, -0.28, 0]), B('handR', 'forearmR', [0, -0.25, 0], [0, -0.1, 0]),
  B('thighL', 'hips', [0.1, -0.05, 0]), B('shinL', 'thighL', [0, -0.42, 0]), B('footL', 'shinL', [0, -0.4, 0], [0, -0.03, 0.15]),
  B('thighR', 'hips', [-0.1, -0.05, 0]), B('shinR', 'thighR', [0, -0.42, 0]), B('footR', 'shinR', [0, -0.4, 0], [0, -0.03, 0.15]),
  B('scarf0', 'neck', [0.03, 0.01, -0.11]), B('scarf1', 'scarf0', [0, -0.13, -0.05]), B('scarf2', 'scarf1', [0, -0.13, -0.04]), B('scarf3', 'scarf2', [0, -0.13, -0.03], [0, -0.1, -0.02]),
  B('lantern', 'hips', [-0.21, -0.04, 0.06], [0, -0.22, 0]),
];

/** Moves a primitive to a bind-pose position (and optional rotation). */
const at = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
  geo.rotateX(rx); geo.rotateY(ry); geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
};

/** A capsule between two points. */
function limb(a, b, r0, r1, radial = 10) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const len = from.distanceTo(to);
  const geo = new THREE.CylinderGeometry(r1, r0, len, radial, 4, false);
  geo.translate(0, len / 2, 0);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  geo.translate(from.x, from.y, from.z);
  return geo;
}

/** Lathe from [radius, y] pairs, optionally open at the front by `gap` radians. */
function lathe(profile, segments = 24, gap = 0) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  // Lathe angle 0 is +Z (x = r sin a, z = r cos a); starting at gap/2 centres the gap on +Z, the
  // character's front. (It started at PI/2 + gap/2, which put the opening on the left side.)
  const start = gap / 2;
  const geo = new THREE.LatheGeometry(pts, segments, start, Math.PI * 2 - gap);
  return geo;
}

/** An ellipsoid (radii rx, ry, rz) at a point, turned by (rx, ry, rz) radians. */
const blob = (r, x, y, z, sx = 1, sy = 1, sz = 1, turn = [0, 0, 0], seg = 14) => {
  const geo = new THREE.SphereGeometry(r, seg, Math.max(8, seg - 4));
  geo.scale(sx, sy, sz);
  return at(geo, x, y, z, ...turn);
};

// The head: a slightly flattened sphere, big on purpose (a hero reads by face and hair).
const HEAD = { y: 1.665, z: 0.02, r: look.proportions.headRadius };
/** A point on the head's front surface at (x, y), pushed out by `lift`. */
const onFace = (x, y, lift = 0) => {
  const dx = x;
  const dy = y - HEAD.y;
  const dz = Math.sqrt(Math.max(0, HEAD.r * HEAD.r - dx * dx - dy * dy)) * look.proportions.faceDepth;
  return [x, y, HEAD.z + dz + lift];
};

function buildGeometry(rig) {
  const pieces = { jacket: [], lining: [], shirt: [], pants: [], skin: [], hair: [], leather: [], scarf: [], metal: [], glow: [], accent: [], eye: [], white: [], blush: [] };
  const add = (mat, geo, bones, falloff) => pieces[mat].push(skin(part(geo), rig, bones, falloff));
  const S = (side) => (side === 'L' ? 1 : -1);
  const HR = HEAD.r;

  // Torso: a cream shirt, belt, a Seal-Card pouch on the belt, a satchel strap across the chest.
  add('shirt', lathe([[0.001, 0.8], [0.15, 0.82], [0.17, 0.95], [0.155, 1.12], [0.18, 1.3], [0.16, 1.42], [0.07, 1.48], [0.001, 1.49]], 20),
    ['hips', 'spine', 'chest', 'neck']);
  add('leather', at(new THREE.TorusGeometry(0.172, 0.026, 8, 28), 0, 0.93, 0, Math.PI / 2), ['hips'], 6);
  add('metal', at(new THREE.BoxGeometry(0.05, 0.045, 0.02), 0, 0.93, 0.19), ['hips'], 6);
  add('accent', at(new THREE.BoxGeometry(0.085, 0.1, 0.045, 2, 2, 2), 0.1, 0.89, 0.15, 0, -0.5, 0), ['hips'], 6);
  const strap = new THREE.BoxGeometry(0.038, 0.66, 0.014);
  add('leather', at(strap.clone(), 0.01, 1.17, 0.185, 0, 0, 0.62), ['chest', 'spine'], 4);
  add('leather', at(strap.clone(), 0.01, 1.17, -0.185, 0, 0, -0.62), ['chest', 'spine'], 4);

  // Head and neck.
  add('skin', blob(HR, 0, HEAD.y, HEAD.z, 1, 1.02, 0.98, [0, 0, 0], 24), ['head'], 8);
  add('skin', limb([0, 1.44, 0], [0, 1.56, 0.005], 0.05, 0.047, 10), ['neck', 'head', 'chest'], 4);
  for (const side of ['L', 'R']) {
    const s = S(side);
    add('skin', blob(0.028, s * HR * 0.98, HEAD.y - 0.01, HEAD.z - 0.01, 0.5, 1, 0.8), ['head'], 8);   // ears
  }

  // Face: big dark eyes with catchlights, brows, a small mouth, blush.
  const F = look.face;
  for (const side of ['L', 'R']) {
    const s = S(side);
    const [ex, ey, ez] = onFace(s * F.eyeSpacing, HEAD.y + F.eyeHeight, -0.004);
    add('eye', blob(1, ex, ey, ez, F.eyeSize[0], F.eyeSize[1], 0.012, [0, s * 0.38, 0]), ['head'], 10);
    const [cx, cy, cz] = onFace(s * F.eyeSpacing + s * F.eyeSize[0] * 0.3, HEAD.y + F.eyeHeight + F.eyeSize[1] * 0.35, 0.006);
    add('white', blob(F.eyeSize[0] * 0.34, cx, cy, cz, 1, 1, 0.5), ['head'], 10);
    const [bx, by, bz] = onFace(s * F.eyeSpacing, HEAD.y + F.eyeHeight + F.eyeSize[1] + 0.022, 0.004);
    add('hair', at(new THREE.CapsuleGeometry(0.008, 0.04, 4, 8), bx, by, bz, 0, s * 0.35, Math.PI / 2 - s * 0.18), ['head'], 10);
    const [kx, ky, kz] = onFace(s * F.blushSpacing, HEAD.y + F.blushHeight, -0.002);
    add('blush', blob(1, kx, ky, kz, 0.022, 0.012, 0.006, [0, s * 0.6, 0]), ['head'], 10);
  }
  const [mx, my, mz] = onFace(0, HEAD.y + F.mouthHeight, -0.002);
  add('eye', blob(1, mx, my, mz, 0.017, 0.006, 0.006), ['head'], 10);

  // Hair: a cap over the top and back, a fringe of lumps, side locks and one stubborn tuft.
  const cap = new THREE.SphereGeometry(HR * 1.09, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.36);
  add('hair', at(cap, 0, HEAD.y + 0.012, HEAD.z - 0.006), ['head'], 8);
  const back = new THREE.SphereGeometry(HR * 1.07, 26, 18, Math.PI * 0.85, Math.PI * 1.3, 0, Math.PI * 0.8);
  add('hair', at(back, 0, HEAD.y + 0.005, HEAD.z - 0.012), ['head'], 8);
  for (let i = 0; i < 5; i += 1) {
    const u = (i - 2) / 2;
    const [fx, fy, fz] = onFace(u * 0.1, HEAD.y + 0.085 - Math.abs(u) * 0.02, 0.004);
    add('hair', blob(0.05, fx, fy, fz - 0.01, 0.95, 0.7, 0.6, [-0.5, u * 0.5, -u * 0.35]), ['head'], 8);
  }
  for (const side of ['L', 'R']) {
    const s = S(side);
    add('hair', blob(0.05, s * HR * 0.93, HEAD.y - 0.035, HEAD.z + 0.04, 0.55, 1.35, 0.75, [0.15, 0, s * 0.12]), ['head'], 8);
  }
  const tuft = new THREE.ConeGeometry(0.03, 0.13, 8);
  add('hair', at(tuft, 0.02, HEAD.y + HR + 0.05, HEAD.z - 0.02, -0.7, 0, -0.35), ['head'], 8);

  // The back of the head is what the follow camera shows nearly all the time, and one smooth
  // sphere read as a bald brown ball. Overlapping locks give it a silhouette, a ragged nape
  // ends the hairline, and a short tied tail with a gold band (the scarf's colour) names him.
  const H = look.hair;
  for (let i = 0; i < H.locks; i += 1) {
    const u = (i / (H.locks - 1)) * 2 - 1;                       // -1 left .. 1 right
    const sweep = u * H.spread;
    const drop = H.dropMid + (1 - Math.abs(u)) * H.dropCentre;
    add('hair', blob(H.lockRadius, Math.sin(sweep) * HR * 1.02, HEAD.y - drop, HEAD.z - Math.cos(sweep) * HR * 0.95,
      0.8, 1.45, 0.75, [0.35 - Math.abs(u) * 0.2, sweep, -u * 0.25]), ['head', 'neck'], 8);
  }
  for (let i = 0; i < H.nape; i += 1) {
    const u = (i / (H.nape - 1)) * 2 - 1;
    const sweep = u * H.spread * 0.8;
    add('hair', blob(H.napeRadius, Math.sin(sweep) * HR * 0.92, HEAD.y - H.napeDrop - Math.abs(u) * 0.012, HEAD.z - Math.cos(sweep) * HR * 0.88,
      1, 0.8, 0.8, [0.5, sweep, 0]), ['head', 'neck'], 8);
  }
  const hairTail = blob(H.tailRadius, 0, HEAD.y - H.tailDrop, HEAD.z - HR * 1.02, 0.85, 1.5, 0.85, [0.45, 0, 0], 12);
  add('hair', hairTail, ['head', 'neck'], 6);
  add('scarf', at(new THREE.TorusGeometry(H.tailRadius * 0.82, 0.009, 6, 14), 0, HEAD.y - H.tailDrop + H.tailRadius * 0.55, HEAD.z - HR * 1.02, Math.PI / 2 - 0.45), ['head', 'neck'], 6);

  // The jacket: shoulders to mid-thigh, open down the front, lined in the accent colour, with
  // the hood down and bunched on the shoulders.
  const J = look.proportions;
  const jacket = [[0.25, 1.43], [0.27, 1.34], [0.245, 1.15], [0.235, 1.0], [0.275, 0.82], [0.31, 0.68]];
  add('jacket', lathe(jacket, 28, J.jacketGap), ['chest', 'spine', 'hips', 'thighL', 'thighR'], 3);
  // The lining runs a little past the hem, so it shows as a coloured band all the way round.
  const lined = jacket.map(([r, y]) => [r * 0.965, y]);
  lined.push([0.318, 0.65]);
  add('lining', lathe(lined.reverse(), 28, J.jacketGap), ['chest', 'spine', 'hips', 'thighL', 'thighR'], 3);
  add('jacket', at(new THREE.TorusGeometry(0.15, 0.055, 10, 24), 0, 1.47, -0.035, Math.PI / 2 + 0.4), ['neck', 'chest'], 4);
  add('jacket', blob(1, 0, 1.4, -0.215, 0.16, 0.13, 0.08, [0.25, 0, 0]), ['chest'], 4);

  for (const side of ['L', 'R']) {
    const s = S(side);
    // Sleeves to the wrist with a lined cuff; gloves.
    add('jacket', limb([0.19 * s, 1.42, 0], [0.19 * s, 1.13, 0], 0.075, 0.062, 12), [`upperArm${side}`, `forearm${side}`, 'chest'], 4);
    add('jacket', limb([0.19 * s, 1.13, 0], [0.19 * s, 0.93, 0], 0.06, 0.056, 12), [`upperArm${side}`, `forearm${side}`, `hand${side}`], 4);
    add('lining', at(new THREE.TorusGeometry(0.056, 0.014, 6, 16), 0.19 * s, 0.925, 0, Math.PI / 2), [`forearm${side}`, `hand${side}`], 6);
    add('leather', blob(0.06, 0.19 * s, 0.84, 0.01, 1, 1.2, 0.9), [`hand${side}`], 8);
    // Trousers, boots with a coloured cuff.
    add('pants', limb([0.1 * s, 0.88, 0], [0.1 * s, 0.46, 0], 0.088, 0.07, 12), ['hips', `thigh${side}`, `shin${side}`], 4);
    add('leather', limb([0.1 * s, 0.48, 0], [0.1 * s, 0.12, 0.01], 0.078, 0.068, 12), [`thigh${side}`, `shin${side}`, `foot${side}`], 4);
    add('lining', at(new THREE.TorusGeometry(0.078, 0.017, 6, 18), 0.1 * s, 0.47, 0, Math.PI / 2), [`thigh${side}`, `shin${side}`], 4);
    const boot = new THREE.CapsuleGeometry(0.066, 0.15, 6, 12);
    boot.rotateX(Math.PI / 2);
    add('leather', at(boot, 0.1 * s, 0.065, 0.055), [`shin${side}`, `foot${side}`], 6);
  }

  // Scarf: a wrap at the neck and a tail down the back along the scarf chain.
  add('scarf', at(new THREE.TorusGeometry(0.1, 0.036, 10, 24), 0, 1.47, -0.005, Math.PI / 2 + 0.15), ['neck', 'chest'], 5);
  const tail = new THREE.PlaneGeometry(0.11, 0.5, 1, 8);
  tail.translate(0, -0.25, 0);
  tail.rotateX(-0.25);
  tail.translate(0.03, 1.47, -0.12);
  add('scarf', tail, ['scarf0', 'scarf1', 'scarf2', 'scarf3'], 5);

  // Satchel on the left hip (the strap crosses the chest to it); the seal lantern on the right.
  add('leather', at(new THREE.BoxGeometry(0.17, 0.15, 0.08, 2, 2, 2), 0.22, 0.86, -0.06), ['hips'], 6);
  add('lining', at(new THREE.BoxGeometry(0.175, 0.05, 0.085), 0.22, 0.915, -0.06), ['hips'], 6);
  add('metal', at(new THREE.TorusGeometry(0.03, 0.006, 6, 12), -0.21, 0.87, 0.06, Math.PI / 2), ['lantern'], 10);
  add('metal', at(new THREE.CylinderGeometry(0.045, 0.05, 0.02, 10), -0.21, 0.79, 0.06), ['lantern'], 10);
  add('metal', at(new THREE.CylinderGeometry(0.05, 0.045, 0.02, 10), -0.21, 0.66, 0.06), ['lantern'], 10);
  add('glow', at(new THREE.CylinderGeometry(0.036, 0.036, 0.11, 10), -0.21, 0.725, 0.06), ['lantern'], 10);

  return pieces;
}

function materials(palette = look.palette) {
  const bond = uniform(look.lanternGlow.idle);
  // Rim light: a sky-tinted edge so the apprentice separates from dark ground and backlight.
  const rimColor = uniform(color(look.rim.color));
  const rimStrength = uniform(look.rim.strength);
  const viewDir = normalize(vec3(0).sub(positionView));
  const rim = rimColor.mul(pow(float(1).sub(clamp(dot(normalView, viewDir), 0, 1)), look.rim.power)).mul(rimStrength);
  const std = (hex, rough, extra = {}) => new THREE.MeshStandardNodeMaterial({ color: hex, roughness: rough, ...extra });
  const phys = (hex, rough, sheenHex, sheen, extra = {}) => new THREE.MeshPhysicalNodeMaterial({ color: hex, roughness: rough, sheen, sheenColor: new THREE.Color(sheenHex), sheenRoughness: 0.5, ...extra });
  const P = { ...look.palette, ...palette };
  const mats = {
    jacket: phys(P.jacket, 0.8, P.jacketSheen, 0.35),
    lining: std(P.lining, 0.75, { side: THREE.DoubleSide }),
    shirt: std(P.shirt, 0.85),
    pants: std(P.pants, 0.86),
    skin: phys(P.skin, 0.55, '#ffd6b8', 0.25),
    hair: phys(P.hair, 0.5, P.hairSheen, 0.9, { side: THREE.DoubleSide }),
    leather: std(P.leather, 0.62),
    scarf: phys(P.scarf, 0.8, P.scarfSheen, 0.8, { side: THREE.DoubleSide }),
    accent: std(P.accent, 0.6),
    metal: std(P.metal, 0.35, { metalness: 0.9 }),
    glow: std('#1a1408', 0.4),
    eye: std(P.eye, 0.15),
    white: std('#ffffff', 0.3),
    blush: std(P.blush, 0.8),
  };
  mats.glow.emissiveNode = color(look.lanternGlow.color).mul(bond);
  mats.white.emissiveNode = color('#ffffff').mul(0.6);
  for (const k of ['jacket', 'lining', 'shirt', 'pants', 'skin', 'hair', 'leather', 'scarf', 'accent']) {
    const m = mats[k];
    m.colorNode = vec4(materialColor.rgb.mul(brush(bindPosition, 'apprentice', bindNormal)), 1);
    m.emissiveNode = rim;
    stylize(m);
  }
  for (const k of ['metal', 'eye', 'blush']) stylize(mats[k]);
  return { mats, bond };
}

// --- animation ------------------------------------------------------------------------------
// Conventions (bind pose faces +Z): on a bone that points DOWN (legs, arms), negative X swings
// its end forward; on a bone that points UP (spine, chest), positive X leans forward.

function idle() {
  const d = 3.4;
  return clip('idle', d, [
    pos('hips', [[0, [0, 0.92, 0]], [d / 2, [0, 0.905, 0]], [d, [0, 0.92, 0]]]),
    swing('chest', d, 0, 0.02, -0.015),
    rot('head', [[0, [0.02, 0.12, 0]], [d * 0.45, [-0.03, -0.18, 0.02]], [d, [0.02, 0.12, 0]]]),
    swing('upperArmL', d, 2, 0.1, 0.14), swing('upperArmR', d, 2, -0.1, -0.14),
    rot('forearmL', [[0, [-0.15, 0, 0]], [d, [-0.15, 0, 0]]]), rot('forearmR', [[0, [-0.15, 0, 0]], [d, [-0.15, 0, 0]]]),
  ]);
}

/** Walk and run share a gait generator; `p` is stride power. */
function gait(name, d, p, lean) {
  const h = d / 2;
  const legSwing = (bone, sign) => rot(bone, [[0, [-0.5 * p * sign, 0, 0]], [h, [0.5 * p * sign, 0, 0]], [d, [-0.5 * p * sign, 0, 0]]]);
  const knee = (bone, phase) => rot(bone, phase
    ? [[0, [0.1, 0, 0]], [h * 0.55, [0.85 * p, 0, 0]], [h, [0.25, 0, 0]], [d, [0.1, 0, 0]]]
    : [[0, [0.25, 0, 0]], [h, [0.1, 0, 0]], [h + h * 0.55, [0.85 * p, 0, 0]], [d, [0.25, 0, 0]]]);
  const bob = 0.03 * p;
  return clip(name, d, [
    pos('hips', [[0, [0, 0.92 - bob, 0]], [d * 0.25, [0, 0.92 + bob, 0]], [h, [0, 0.92 - bob, 0]], [d * 0.75, [0, 0.92 + bob, 0]], [d, [0, 0.92 - bob, 0]]]),
    rot('spine', [[0, [lean, -0.08 * p, 0]], [h, [lean, 0.08 * p, 0]], [d, [lean, -0.08 * p, 0]]]),
    legSwing('thighL', 1), legSwing('thighR', -1),
    knee('shinL', true), knee('shinR', false),
    rot('upperArmL', [[0, [0.38 * p, 0, 0.1]], [h, [-0.38 * p, 0, 0.1]], [d, [0.38 * p, 0, 0.1]]]),
    rot('upperArmR', [[0, [-0.38 * p, 0, -0.1]], [h, [0.38 * p, 0, -0.1]], [d, [-0.38 * p, 0, -0.1]]]),
    rot('forearmL', [[0, [-0.3 - 0.5 * (p - 1), 0, 0]], [d, [-0.3 - 0.5 * (p - 1), 0, 0]]]),
    rot('forearmR', [[0, [-0.3 - 0.5 * (p - 1), 0, 0]], [d, [-0.3 - 0.5 * (p - 1), 0, 0]]]),
    rot('head', [[0, [-lean * 0.6, 0, 0]], [d, [-lean * 0.6, 0, 0]]]),
  ]);
}

/** Stalking: low, slow, weight forward. Used while crouched to sneak up on a creature. */
function stalk() {
  const d = 1.4;
  const h = d / 2;
  return clip('stalk', d, [
    pos('hips', [[0, [0, 0.66, 0]], [h, [0, 0.64, 0]], [d, [0, 0.66, 0]]]),
    rot('spine', [[0, [0.42, 0, 0]], [d, [0.42, 0, 0]]]),
    rot('head', [[0, [-0.35, 0.05, 0]], [h, [-0.35, -0.05, 0]], [d, [-0.35, 0.05, 0]]]),
    rot('thighL', [[0, [-1.05, 0, 0]], [h, [-0.55, 0, 0]], [d, [-1.05, 0, 0]]]),
    rot('thighR', [[0, [-0.55, 0, 0]], [h, [-1.05, 0, 0]], [d, [-0.55, 0, 0]]]),
    rot('shinL', [[0, [1.25, 0, 0]], [h, [0.9, 0, 0]], [d, [1.25, 0, 0]]]),
    rot('shinR', [[0, [0.9, 0, 0]], [h, [1.25, 0, 0]], [d, [0.9, 0, 0]]]),
    rot('upperArmL', [[0, [-0.35, 0, 0.18]], [d, [-0.35, 0, 0.18]]]),
    rot('upperArmR', [[0, [-0.35, 0, -0.18]], [d, [-0.35, 0, -0.18]]]),
    rot('forearmL', [[0, [-0.7, 0, 0]], [d, [-0.7, 0, 0]]]),
    rot('forearmR', [[0, [-0.7, 0, 0]], [d, [-0.7, 0, 0]]]),
  ]);
}

function crouch() {
  const d = 2.4;
  return clip('crouch', d, [
    pos('hips', [[0, [0, 0.64, 0]], [d / 2, [0, 0.625, 0]], [d, [0, 0.64, 0]]]),
    rot('spine', [[0, [0.38, 0, 0]], [d, [0.38, 0, 0]]]),
    rot('head', [[0, [-0.3, 0.2, 0]], [d / 2, [-0.3, -0.2, 0]], [d, [-0.3, 0.2, 0]]]),
    rot('thighL', [[0, [-0.95, 0, 0.08]], [d, [-0.95, 0, 0.08]]]),
    rot('thighR', [[0, [-0.8, 0, -0.08]], [d, [-0.8, 0, -0.08]]]),
    rot('shinL', [[0, [1.2, 0, 0]], [d, [1.2, 0, 0]]]),
    rot('shinR', [[0, [1.05, 0, 0]], [d, [1.05, 0, 0]]]),
    rot('upperArmL', [[0, [-0.4, 0, 0.2]], [d, [-0.4, 0, 0.2]]]),
    rot('upperArmR', [[0, [-0.4, 0, -0.2]], [d, [-0.4, 0, -0.2]]]),
    rot('forearmL', [[0, [-0.8, 0, 0]], [d, [-0.8, 0, 0]]]),
    rot('forearmR', [[0, [-0.8, 0, 0]], [d, [-0.8, 0, 0]]]),
  ]);
}

function jump() {
  const d = 0.5;
  return clip('jump', d, [
    rot('thighL', [[0, [-0.2, 0, 0]], [d, [-0.9, 0, 0]]]),
    rot('thighR', [[0, [-0.1, 0, 0]], [d, [-0.3, 0, 0]]]),
    rot('shinL', [[0, [0.3, 0, 0]], [d, [1.2, 0, 0]]]),
    rot('shinR', [[0, [0.2, 0, 0]], [d, [0.7, 0, 0]]]),
    rot('upperArmL', [[0, [0.3, 0, 0.2]], [d, [-1.2, 0, 0.4]]]),
    rot('upperArmR', [[0, [0.3, 0, -0.2]], [d, [-1.0, 0, -0.4]]]),
    rot('spine', [[0, [0.15, 0, 0]], [d, [-0.05, 0, 0]]]),
  ]);
}

function fall() {
  const d = 0.8;
  return clip('fall', d, [
    rot('thighL', [[0, [-0.6, 0, 0.1]], [d / 2, [-0.5, 0, 0.12]], [d, [-0.6, 0, 0.1]]]),
    rot('thighR', [[0, [-0.2, 0, -0.1]], [d / 2, [-0.3, 0, -0.12]], [d, [-0.2, 0, -0.1]]]),
    rot('shinL', [[0, [0.9, 0, 0]], [d, [0.9, 0, 0]]]),
    rot('shinR', [[0, [0.5, 0, 0]], [d, [0.5, 0, 0]]]),
    rot('upperArmL', [[0, [-0.6, 0, 0.9]], [d / 2, [-0.5, 0, 1.0]], [d, [-0.6, 0, 0.9]]]),
    rot('upperArmR', [[0, [-0.6, 0, -0.9]], [d / 2, [-0.5, 0, -1.0]], [d, [-0.6, 0, -0.9]]]),
  ]);
}

/** Seal Card throw: wind back, flick across the body. */
function throwCard() {
  const d = 0.72;
  return clip('throw', d, [
    rot('upperArmR', [[0, [0, 0, -0.1]], [0.26, [-0.4, 0.6, -1.4]], [0.4, [-1.3, -0.5, -0.4]], [d, [0, 0, -0.1]]]),
    rot('forearmR', [[0, [-0.2, 0, 0]], [0.26, [-1.6, 0, 0]], [0.4, [-0.1, 0, 0]], [d, [-0.2, 0, 0]]]),
    rot('chest', [[0, [0, 0, 0]], [0.26, [0, -0.55, 0]], [0.42, [0.1, 0.45, 0]], [d, [0, 0, 0]]]),
    rot('thighL', [[0, [0, 0, 0]], [0.4, [-0.35, 0, 0]], [d, [0, 0, 0]]]),
  ]);
}

/** Brace: guard up against an incoming blow. */
function brace() {
  const d = 0.5;
  return clip('brace', d, [
    rot('upperArmL', [[0, [0, 0, 0.1]], [0.12, [-1.5, 0, -0.5]], [d, [0, 0, 0.1]]]),
    rot('upperArmR', [[0, [0, 0, -0.1]], [0.12, [-1.5, 0, 0.5]], [d, [0, 0, -0.1]]]),
    rot('forearmL', [[0, [-0.15, 0, 0]], [0.12, [-1.9, 0, 0]], [d, [-0.15, 0, 0]]]),
    rot('forearmR', [[0, [-0.15, 0, 0]], [0.12, [-1.9, 0, 0]], [d, [-0.15, 0, 0]]]),
    rot('spine', [[0, [0, 0, 0]], [0.12, [0.25, 0, 0]], [d, [0, 0, 0]]]),
    pos('hips', [[0, [0, 0.92, 0]], [0.12, [0, 0.86, -0.06]], [d, [0, 0.92, 0]]]),
  ]);
}

/**
 * The apprentice, or with `palette` (a partial palette) and `height` a villager on the same rig:
 * villagers carry no lantern light, and their lantern/scarf pieces are hidden.
 */
export function buildApprentice({ palette = null, height = 1, villager = false } = {}) {
  const rig = defineSkeleton(SPECS);
  const pieces = buildGeometry(rig);
  if (villager) { pieces.metal = []; pieces.glow = []; pieces.accent = []; }
  const { mats, bond } = materials(palette ?? look.palette);
  const { group, meshes } = assemble(rig, pieces, mats);
  addOutlines(group, [meshes.jacket, meshes.shirt, meshes.pants, meshes.skin, meshes.hair, meshes.leather, meshes.scarf], 'apprentice');

  // Only the big pieces cast shadows; eyes, blush, cuffs and trims would add a shadow draw each
  // for a few pixels nobody can see.
  for (const [k, m] of Object.entries(meshes)) m.castShadow = ['jacket', 'pants', 'hair', 'skin', 'shirt'].includes(k);
  group.scale.setScalar(height);
  if (villager) return { group, meshes, bones: rig.bones, clips: [idle(), gait('walk', 1.05, 1.0, 0.06)] };

  // A small warm light in the lantern: at night it is the only light the apprentice carries.
  const light = new THREE.PointLight(new THREE.Color(look.lanternGlow.color), 0, look.lanternGlow.lightDistance, 2);
  light.castShadow = false;
  light.position.set(0, -0.14, 0);
  rig.bones.get('lantern').add(light);

  return {
    group,
    meshes,
    bones: rig.bones,
    clips: [idle(), gait('walk', 1.05, 1.0, 0.06), gait('run', 0.64, 1.6, 0.26), stalk(), crouch(), jump(), fall(), throwCard(), brace()],
    /** 0..1 bond strength of the active companion; brightens the lantern. */
    setBond(level, night) {
      bond.value = look.lanternGlow.idle + level * (look.lanternGlow.full - look.lanternGlow.idle);
      light.intensity = (night ? look.lanternGlow.nightLight : look.lanternGlow.dayLight) * (0.5 + level * 0.5);
    },
  };
}

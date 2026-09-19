// The warden's apprentice: hooded cloak, trailing scarf, seal lantern at the hip.
//
// Built in bind pose facing +Z. Smooth-skinned (see skeleton.js). The scarf and lantern
// bones are left out of every clip on purpose - Player drives them with secondary motion,
// so they swing from the character's actual movement instead of repeating a loop.
import * as THREE from 'three/webgpu';
import { uniform, color, float, materialColor, vec4 } from 'three/tsl';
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
  const start = Math.PI / 2 + gap / 2;       // the gap is centred on +Z, the character's front
  const geo = new THREE.LatheGeometry(pts, segments, start, Math.PI * 2 - gap);
  return geo;
}

function buildGeometry(rig) {
  const pieces = { cloak: [], tunic: [], skin: [], leather: [], scarf: [], metal: [], glow: [] };
  const add = (mat, geo, bones, falloff) => pieces[mat].push(skin(part(geo), rig, bones, falloff));
  const S = (side) => (side === 'L' ? 1 : -1);

  // Torso under the cloak.
  add('tunic', lathe([[0.001, 0.8], [0.15, 0.82], [0.17, 0.95], [0.155, 1.12], [0.18, 1.3], [0.16, 1.42], [0.07, 1.48], [0.001, 1.49]], 20),
    ['hips', 'spine', 'chest', 'neck']);
  add('leather', at(new THREE.TorusGeometry(0.168, 0.022, 8, 28), 0, 0.93, 0, Math.PI / 2), ['hips'], 6);

  // Head, then the hood that frames it.
  add('skin', at(new THREE.SphereGeometry(0.115, 20, 16), 0, 1.64, 0.015), ['head'], 8);
  add('skin', limb([0, 1.44, 0], [0, 1.56, 0.005], 0.05, 0.047, 10), ['neck', 'head', 'chest'], 4);
  add('cloak', lathe([[0.05, 1.83], [0.13, 1.8], [0.165, 1.7], [0.17, 1.58], [0.2, 1.48], [0.26, 1.42]], 26, 1.25),
    ['head', 'neck', 'chest'], 3);

  // The cloak: shoulders to just below the knee, open down the front.
  add('cloak', lathe([[0.25, 1.43], [0.27, 1.34], [0.26, 1.15], [0.28, 0.95], [0.33, 0.72], [0.37, 0.52]], 28, 1.1),
    ['chest', 'spine', 'hips', 'thighL', 'thighR'], 3);

  for (const side of ['L', 'R']) {
    const s = S(side);
    // Sleeves, forearms, gloves.
    add('cloak', limb([0.19 * s, 1.42, 0], [0.19 * s, 1.13, 0], 0.07, 0.058, 12), [`upperArm${side}`, `forearm${side}`, 'chest'], 4);
    add('tunic', limb([0.19 * s, 1.13, 0], [0.19 * s, 0.9, 0], 0.052, 0.045, 10), [`upperArm${side}`, `forearm${side}`, `hand${side}`], 4);
    add('leather', at(new THREE.SphereGeometry(0.052, 12, 10), 0.19 * s, 0.84, 0.01, 0, 0, 0).scale(1, 1.25, 0.9), [`hand${side}`], 8);
    // Legs and boots.
    add('tunic', limb([0.1 * s, 0.88, 0], [0.1 * s, 0.46, 0], 0.085, 0.068, 12), ['hips', `thigh${side}`, `shin${side}`], 4);
    add('leather', limb([0.1 * s, 0.46, 0], [0.1 * s, 0.12, 0.01], 0.07, 0.062, 12), [`thigh${side}`, `shin${side}`, `foot${side}`], 4);
    const boot = new THREE.CapsuleGeometry(0.058, 0.13, 6, 12);
    boot.rotateX(Math.PI / 2);
    add('leather', at(boot, 0.1 * s, 0.06, 0.05), [`shin${side}`, `foot${side}`], 6);
  }

  // Scarf: a wrap at the neck and a tail down the back along the scarf chain.
  add('scarf', at(new THREE.TorusGeometry(0.1, 0.034, 10, 24), 0, 1.47, -0.005, Math.PI / 2 + 0.15), ['neck', 'chest'], 5);
  const tail = new THREE.PlaneGeometry(0.1, 0.5, 1, 8);
  tail.translate(0, -0.25, 0);
  tail.rotateX(-0.25);
  tail.translate(0.03, 1.47, -0.12);
  add('scarf', tail, ['scarf0', 'scarf1', 'scarf2', 'scarf3'], 5);

  // Satchel on the right hip; the seal lantern hangs on the left.
  add('leather', at(new THREE.BoxGeometry(0.16, 0.14, 0.07, 2, 2, 2), 0.2, 0.86, -0.06), ['hips'], 6);
  add('metal', at(new THREE.TorusGeometry(0.03, 0.006, 6, 12), -0.21, 0.87, 0.06, Math.PI / 2), ['lantern'], 10);
  add('metal', at(new THREE.CylinderGeometry(0.045, 0.05, 0.02, 10), -0.21, 0.79, 0.06), ['lantern'], 10);
  add('metal', at(new THREE.CylinderGeometry(0.05, 0.045, 0.02, 10), -0.21, 0.66, 0.06), ['lantern'], 10);
  add('glow', at(new THREE.CylinderGeometry(0.036, 0.036, 0.11, 10), -0.21, 0.725, 0.06), ['lantern'], 10);

  return pieces;
}

function materials() {
  const bond = uniform(float(look.lanternGlow.idle));
  const cloak = new THREE.MeshPhysicalNodeMaterial({ color: look.cloak, roughness: 0.82, sheen: 0.25, sheenColor: new THREE.Color(look.cloakSheen), sheenRoughness: 0.6, side: THREE.DoubleSide });
  const tunic = new THREE.MeshStandardNodeMaterial({ color: look.tunic, roughness: 0.86 });
  const skinMat = new THREE.MeshPhysicalNodeMaterial({ color: look.skin, roughness: 0.55, sheen: 0.25, sheenColor: new THREE.Color('#ffd6b8') });
  const leather = new THREE.MeshStandardNodeMaterial({ color: look.leather, roughness: 0.62 });
  const scarf = new THREE.MeshPhysicalNodeMaterial({ color: look.scarf, roughness: 0.8, sheen: 0.8, sheenColor: new THREE.Color(look.scarfSheen), side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardNodeMaterial({ color: look.metal, roughness: 0.35, metalness: 0.9 });
  const glow = new THREE.MeshStandardNodeMaterial({ color: '#1a1408', roughness: 0.4 });
  glow.emissiveNode = color(look.lanternGlow.color).mul(bond);
  for (const m of [cloak, tunic, skinMat, leather, scarf]) {
    m.colorNode = vec4(materialColor.rgb.mul(brush(bindPosition, 'apprentice', bindNormal)), 1);
    stylize(m);
  }
  stylize(metal);
  return { mats: { cloak, tunic, skin: skinMat, leather, scarf, metal, glow }, bond };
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

export function buildApprentice() {
  const rig = defineSkeleton(SPECS);
  const pieces = buildGeometry(rig);
  const { mats, bond } = materials();
  const { group, meshes } = assemble(rig, pieces, mats);
  addOutlines(group, [meshes.cloak, meshes.tunic, meshes.skin, meshes.leather, meshes.scarf], 'apprentice');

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

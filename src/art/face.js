// Faces: eyelids that blink, brows and a mouth, riding the head bone, with expressions.
//
// addEyes() records where the eyes are; the kit's assemble() calls buildFace() once the rig is
// built. Every part is a small mesh parented to the head bone, so it follows the head with no
// extra skinning. Expressions are poses from data/faces.json that ease in and out; battles call
// face.express('hurt', 0.7) and the face returns to idle by itself.
import * as THREE from 'three/webgpu';
import cfg from '../../data/faces.json';
import { ellipsoid, solid } from './creatureKit.js';

let ink = null;
const inkMaterial = () => {
  ink ??= new THREE.MeshStandardNodeMaterial({ color: cfg.ink, roughness: 0.6 });
  return ink;
};

/** Places a mesh authored in bind-pose root space under `bone`, keeping its bind transform. */
function attach(bone, mesh, at, quat = new THREE.Quaternion()) {
  const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert();
  const m = new THREE.Matrix4().compose(at, quat, new THREE.Vector3(1, 1, 1)).premultiply(inv);
  m.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.userData.baseScale = mesh.scale.clone();
  mesh.userData.baseQuat = mesh.quaternion.clone();
  mesh.userData.basePos = mesh.position.clone();
  bone.add(mesh);
  return mesh;
}

/**
 * @param {object} rig from defineSkeleton, in bind pose
 * @param {{centre: THREE.Vector3, size: number, spread: number, bone: string, z: number}} eyes
 * @param {object} mats the species' material set (lids use its body material)
 * @param {object} spec the species
 */
export function buildFace(rig, eyes, mats, spec, bodyGeo = null) {
  // `faceIdle` overrides the resting expression: evolved forms rest stern, not smiling.
  const idle = { ...cfg.expressions.idle, ...(spec.faceIdle || {}) };
  const plan = { ...cfg.plans.default, ...(cfg.plans[spec.plan] || {}), ...(spec.face || {}) };
  const bone = rig.bones.get(eyes.bone);
  rig.root.updateMatrixWorld(true);
  const { size, spread, centre } = eyes;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const lids = [];
  const brows = [];
  for (const s of [-1, 1]) {
    const x = centre.x + s * spread;
    // Lid: an ellipsoid just larger than the eye, hung from its top edge and scaled down over it.
    const top = size * plan.lidTop;
    const lidGeo = solid(ellipsoid(size * plan.lidWide, top, size * plan.lidDeep, 0, -top, 0, 16), spec.colors.body);
    lidGeo.userData = {};
    const lid = attach(bone, new THREE.Mesh(lidGeo, mats.body), V(x, centre.y + top, eyes.z));
    lid.castShadow = false;
    lids.push(lid);

    const browGeo = new THREE.CapsuleGeometry(size * plan.browThick, size * plan.browLength, 4, 8);
    browGeo.rotateZ(Math.PI / 2);
    const brow = attach(bone, new THREE.Mesh(browGeo, inkMaterial()), V(x, centre.y + size * plan.browUp, eyes.z + size * plan.browForward));
    brow.userData.side = s;
    brows.push(brow);
  }

  // Mouth: a smile arc for closed expressions and a dark oval for open ones. It sits on the
  // body's actual surface: a ray from in front of the face finds the skin at mouth height, so one
  // number per plan (how far below the eyes) places it on any head shape.
  let mouthAt = V(centre.x, centre.y - size * plan.mouthDown, eyes.z + size * plan.mouthForward);
  let mouthQuat = new THREE.Quaternion();
  if (bodyGeo) {
    const probe = new THREE.Mesh(bodyGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const from = V(centre.x, centre.y - size * plan.mouthDown, eyes.z + size * cfg.probeReach);
    const hit = new THREE.Raycaster(from, V(0, 0, -1), 0, size * cfg.probeReach * 2).intersectObject(probe)[0];
    if (hit) {
      const n = hit.face.normal.clone();
      if (n.z < 0) n.negate();
      mouthAt = hit.point.clone().addScaledVector(n, size * plan.mouthLift);
      mouthQuat = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), n.lerp(V(0, 0, 1), cfg.mouthFaceForward).normalize());
    }
  }
  const arc = Math.PI * plan.mouthArc;
  const lineGeo = new THREE.TorusGeometry(size * plan.mouthWidth, size * plan.mouthThick, 6, 20, arc);
  lineGeo.rotateZ(-Math.PI / 2 - arc / 2);
  lineGeo.translate(0, size * plan.mouthWidth, 0);
  const line = attach(bone, new THREE.Mesh(lineGeo, inkMaterial()), mouthAt, mouthQuat);
  const openGeo = new THREE.SphereGeometry(size * plan.mouthWidth * 0.7, 14, 10);
  openGeo.scale(1, 0.8, 0.45);
  const open = attach(bone, new THREE.Mesh(openGeo, inkMaterial()), mouthAt.clone().add(V(0, -size * 0.1, 0)), mouthQuat);
  for (const m of [line, open, ...brows]) m.castShadow = false;

  const pose = { ...idle };
  let target = idle;
  let holdUntil = -1;
  let last = null;
  let now = 0;
  let nextBlink = cfg.blink.every[0] + Math.random() * (cfg.blink.every[1] - cfg.blink.every[0]);
  let blinkAt = -1;
  const ease = (a, b, k) => a + (b - a) * k;

  const apply = () => {
    const blink = blinkAt >= 0 ? Math.sin(Math.min(1, (now - blinkAt) / cfg.blink.seconds) * Math.PI) : 0;
    const closed = Math.min(1, Math.max(pose.lid, blink));
    for (const lid of lids) {
      lid.visible = closed > 0.02;
      lid.scale.copy(lid.userData.baseScale);
      lid.scale.y *= Math.max(0.001, closed);
    }
    for (const brow of brows) {
      brow.position.copy(brow.userData.basePos);
      brow.position.y += pose.browLift * size;
      brow.quaternion.copy(brow.userData.baseQuat).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), pose.brow * brow.userData.side));
    }
    line.visible = pose.mouthOpen < 0.25;
    line.scale.copy(line.userData.baseScale);
    line.scale.y *= Math.abs(pose.curve) < 0.15 ? 0.15 * Math.sign(pose.curve || 1) : pose.curve;
    open.visible = pose.mouthOpen >= 0.25;
    open.scale.copy(open.userData.baseScale).multiplyScalar(0.4 + pose.mouthOpen);
  };

  return {
    express(name, hold = 0) {
      target = cfg.expressions[name] || idle;
      holdUntil = hold > 0 ? now + hold : -1;
    },
    /** `time` is the creature's running clock in seconds. */
    update(time) {
      const dt = last === null ? 0 : Math.max(0, Math.min(0.1, time - last));
      last = time;
      now += dt;
      if (holdUntil >= 0 && now >= holdUntil) { target = idle; holdUntil = -1; }
      const k = 1 - Math.exp(-dt / cfg.easeSeconds);
      for (const key of ['lid', 'brow', 'browLift', 'curve', 'mouthOpen']) pose[key] = ease(pose[key], target[key], k);
      nextBlink -= dt;
      if (nextBlink <= 0 && blinkAt < 0) { blinkAt = now; nextBlink = cfg.blink.every[0] + Math.random() * (cfg.blink.every[1] - cfg.blink.every[0]); }
      if (blinkAt >= 0 && now - blinkAt > cfg.blink.seconds) blinkAt = -1;
      apply();
    },
  };
}

// Where a battle stands. The fight happens where the encounter did: two creatures face each other
// on the line from the apprentice to the wild creature, the apprentice waits behind their own,
// and a side-on camera frames both with a slow drift, a punch on every hit and a hit-stop that
// freezes the creatures for a beat.
import * as THREE from 'three/webgpu';
import { takeCreature, releaseCreature } from '../art/creatures.js';
import { Animator } from '../anim/animator.js';
import { stage } from './data.js';

const UP = new THREE.Vector3(0, 1, 0);
const L = stage.layout;
const C = stage.camera;
const clamp = THREE.MathUtils.clamp;

/** Overshoots slightly and settles: a creature popping into the arena. */
function easeOutBack(t) {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

export class Arena {
  constructor({ gfx, field, physics }) {
    this.scene = gfx.scene;
    this.camera = gfx.camera;
    this.field = field;
    this.physics = physics;
    this.sides = { ally: null, foe: null };
    this.spots = null;
    this.stop = 0;
    this.punchAmount = 0;
    this.time = 0;
    this.camPos = new THREE.Vector3();
    this.camInit = false;
  }

  ground(p) {
    p.y = this.field.heightAt(p.x, p.z);
    return p;
  }

  /** Builds a creature for one side. It is placed once the arena is laid out. */
  spawn(side, speciesId) {
    this.despawn(side);
    const built = takeCreature(speciesId);
    const anim = new Animator(built.group, built.clips, 0.15);
    anim.set('idle');
    built.group.scale.setScalar(0.001);
    this.scene.add(built.group);
    this.sides[side] = { built, anim, pop: 0, vanish: -1, time: Math.random() * 5 };
    if (this.spots) this.place(side);
    return this.sides[side];
  }

  place(side) {
    const s = this.sides[side];
    if (!s) return;
    s.built.group.position.copy(this.spots[side]);
    s.built.group.rotation.y = this.facing[side];
    this.aim();
  }

  /** Each creature watches the other's head. */
  aim() {
    if (!this.spots) return;
    for (const [side, other] of [['ally', 'foe'], ['foe', 'ally']]) this.sides[side]?.built.lookAt?.(this.point(other, 0.8));
  }

  despawn(side) {
    const s = this.sides[side];
    if (s) {
      s.anim.mixer.stopAllAction();
      releaseCreature(s.built);
    }
    this.sides[side] = null;
  }

  vanish(side) { if (this.sides[side]) this.sides[side].vanish = 0; }

  appear(side) {
    const s = this.sides[side];
    if (!s) return;
    s.vanish = -1;
    s.pop = 0;
  }

  play(side, clip, options = {}) {
    const s = this.sides[side];
    return s && s.anim.has(clip) ? s.anim.play(clip, { force: true, ...options }) : Promise.resolve();
  }

  /** Lays the arena out on the line from the apprentice to the creature. */
  setup(playerPos, wildPos) {
    const axis = wildPos.clone().sub(playerPos).setY(0);
    if (axis.lengthSq() < 0.01) axis.set(0, 0, 1);
    axis.normalize();
    const heightOf = (side) => (this.sides[side] ? this.sides[side].built.height : 0.6);
    const allyH = heightOf('ally');
    const foeH = heightOf('foe');
    this.axis = axis;
    this.side = new THREE.Vector3().crossVectors(axis, UP).normalize();
    this.tall = Math.max(allyH, foeH);
    this.gap = clamp(L.gapBase + ((allyH + foeH) / 2) * L.gapPerHeight, L.gapMin, L.gapMax);
    const centre = playerPos.clone().add(wildPos).multiplyScalar(0.5);
    this.spots = {
      ally: this.ground(centre.clone().addScaledVector(axis, -this.gap / 2)),
      foe: this.ground(centre.clone().addScaledVector(axis, this.gap / 2)),
    };
    this.centre = this.spots.ally.clone().lerp(this.spots.foe, 0.5);
    // Behind the ally and away from the camera, so the apprentice never blocks the fight.
    this.apprentice = this.ground(this.spots.ally.clone().addScaledVector(axis, -L.apprenticeBack).addScaledVector(this.side, -L.apprenticeSide));
    this.facing = { ally: Math.atan2(axis.x, axis.z), foe: Math.atan2(-axis.x, -axis.z) };
    this.place('ally');
    this.place('foe');
    this.aim();
    this.time = 0;
    this.camInit = false;
    this.anchor();
  }

  /** The camera's resting place: side-on, pulled in if a tree or a slope is in the way. */
  anchor() {
    const distance = C.distanceBase + this.gap * C.distancePerGap + this.tall * C.distancePerHeight;
    this.look = this.centre.clone().addScaledVector(this.axis, this.gap * C.towardFoe);
    this.look.y += C.lookHeight + this.tall * 0.3;
    this.base = this.look.clone().addScaledVector(this.side, distance);
    this.base.y = this.centre.y + C.heightBase + this.tall * C.heightPerHeight;
    const dir = this.base.clone().sub(this.look);
    const length = dir.length();
    dir.normalize();
    const hit = this.physics.ray(this.look, dir, length);
    if (hit) this.base.copy(this.look).addScaledVector(dir, Math.max(1.2, hit.distance - C.padding));
    const floor = this.field.heightAt(this.base.x, this.base.z) + 0.4;
    if (this.base.y < floor) this.base.y = floor;
  }

  hitStop(seconds) { this.stop = Math.max(this.stop, seconds); }
  punch(amount) { this.punchAmount = Math.max(this.punchAmount, amount); }

  /** A point on a side's creature, `frac` of its height up. */
  point(side, frac = 0.5) {
    const p = this.spots[side];
    const h = this.sides[side] ? this.sides[side].built.height : 0.6;
    return new THREE.Vector3(p.x, p.y + h * frac, p.z);
  }

  /** World point -> CSS pixels. */
  screen(world) {
    const v = world.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  /** One simulation step. Returns the step for effects, which hit-stop freezes. */
  update(dt) {
    const frozen = this.stop > 0;
    this.stop = Math.max(0, this.stop - dt);
    const sdt = frozen ? 0 : dt;
    this.time += dt;
    const popTime = stage.timing.popIn;
    for (const s of Object.values(this.sides)) {
      if (!s) continue;
      s.time += sdt;
      s.anim.update(sdt);
      s.built.secondary(s.time, 0);
      let scale = 1;
      if (s.pop < popTime) {
        s.pop += dt;
        scale = Math.max(0.001, easeOutBack(Math.min(1, s.pop / popTime)));
      }
      if (s.vanish >= 0) {
        s.vanish += dt;
        scale *= Math.max(0.001, 1 - s.vanish / popTime);
      }
      s.built.group.scale.setScalar(scale);
    }
    this.punchAmount *= Math.exp(-C.punchDecay * dt);
    return sdt;
  }

  render(frameDt) {
    if (!this.spots) return;
    const drift = Math.sin((this.time / C.driftPeriod) * Math.PI * 2) * C.drift;
    const want = this.base.clone().addScaledVector(this.axis, drift);
    if (!this.camInit) {
      this.camPos.copy(this.camera.position);
      this.camInit = true;
    }
    this.camPos.lerp(want, 1 - Math.exp(-C.ease * frameDt));
    const toLook = this.look.clone().sub(this.camPos).normalize();
    this.camera.position.copy(this.camPos).addScaledVector(toLook, this.punchAmount);
    this.camera.lookAt(this.look);
  }

  clear() {
    this.despawn('ally');
    this.despawn('foe');
    this.spots = null;
    this.stop = 0;
    this.punchAmount = 0;
  }
}

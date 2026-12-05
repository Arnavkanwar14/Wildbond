// The apprentice, under the player's control: camera-relative movement on Rapier's character
// controller, walk/run/crouch-stalk/jump, animation chosen from actual velocity, and
// secondary motion on the scarf and lantern driven by how the body really moves.
import * as THREE from 'three/webgpu';
import tuning from '../../data/physics.json';
import look from '../../data/apprentice.json';
import { buildApprentice } from '../art/apprentice.js';
import { Animator } from '../anim/animator.js';
import { FollowCamera } from './followCamera.js';
import { waterAt } from '../world/depth.js';
import WATER from '../../data/water.json';

const move = tuning.character;
const sec = look.secondary;
const WADE = WATER.wade;
const SWIM = WATER.swim;

export class Player {
  constructor({ scene, physics, input, field, camera, spawn }) {
    this.input = input;
    this.physics = physics;
    this.field = field;

    const y = field.heightAt(spawn[0], spawn[1]);
    this.body = physics.createCharacter({ x: spawn[0], y: y + 0.1, z: spawn[1] });

    this.rig = buildApprentice();
    this.rig.group.rotation.order = 'YXZ';   // facing first, then the swim pitch about his own X
    scene.add(this.rig.group);
    this.anim = new Animator(this.rig.group, this.rig.clips, look.animation.fade);
    this.anim.set('idle');

    this.cam = new FollowCamera(camera, input, physics, field);
    this.cam.exclude = this.body.collider;

    this.velocity = new THREE.Vector3();      // horizontal, m/s
    this.facing = Math.PI;                    // radians about Y; rig faces +Z at 0
    this.crouching = false;
    this.prev = new THREE.Vector3();
    this.curr = new THREE.Vector3();
    const f = this.body.feet;
    this.prev.set(f.x, f.y, f.z);
    this.curr.copy(this.prev);

    this.scarf = [0, 1, 2, 3].map((i) => this.rig.bones.get(`scarf${i}`));
    this.lantern = this.rig.bones.get('lantern');
    this.lanternAngle = new THREE.Vector2();
    this.lanternVel = new THREE.Vector2();
    this.lastVelocity = new THREE.Vector3();
    this.time = 0;
    this.frozen = false;
    this.cameraLocked = false;   // a battle owns the camera
    this.bondLevel = 0.35;       // 0..1, brightens the seal lantern
    this.depth = 0;              // water over the ground at his feet (m)
    this.swimming = false;
    this.pitch = 0;
    this.splashIn = 0;
    this.rippleIn = 0;
    this.splashes = 0;
    this.vfx = null;             // set by main.js once the battle vfx exist (shared particle pool)
  }

  /** Puts the apprentice somewhere directly (a battle spot, a retreat) with no interpolation smear. */
  placeAt(position, facing) {
    this.body.teleport(position);
    this.velocity.set(0, 0, 0);
    this.lastVelocity.set(0, 0, 0);
    this.curr.set(position.x, position.y, position.z);
    this.prev.copy(this.curr);
    if (facing !== undefined) this.facing = facing;
  }

  get position() { return this.curr; }

  /** One simulation step, before physics.step(). */
  update(dt) {
    this.time += dt;
    this.cam.readInput();
    const axis = this.frozen ? { x: 0, y: 0 } : this.input.moveAxis();
    if (!this.frozen && this.input.pressed('crouch')) this.crouching = !this.crouching;
    const sprint = this.input.held('sprint') && !this.crouching;
    if (sprint) this.crouching = false;

    const wish = this.cam.groundForward().multiplyScalar(axis.y).add(this.cam.groundRight().multiplyScalar(axis.x));
    const magnitude = Math.min(1, wish.length());
    if (magnitude > 0) wish.normalize();
    const water = waterAt(this.field, this.curr.x, this.curr.z);
    this.depth = water.depth;
    this.surface = water.surface;
    this.swimming = this.depth > SWIM.depth;
    if (this.swimming) this.crouching = false;
    // Wading slows him toward minSpeed by slowAt; deep water is a slow swim.
    const wade = Math.min(1, Math.max(0, (this.depth - WADE.from) / (WADE.slowAt - WADE.from)));
    const top = this.swimming ? SWIM.speed
      : (this.crouching ? move.crouchSpeed : sprint ? move.runSpeed : move.walkSpeed) * (1 - wade * (1 - WADE.minSpeed));
    const target = wish.multiplyScalar(top * magnitude);

    const accel = move.acceleration * (this.body.grounded ? 1 : move.airControl);
    const dv = target.sub(this.velocity);
    const maxStep = accel * dt;
    if (dv.length() > maxStep) dv.setLength(maxStep);
    this.velocity.add(dv);
    // dash: the live fight's dodge roll drives him at a set velocity (m/s), ignoring input and acceleration.
    if (this.dash) this.velocity.set(this.dash.x, 0, this.dash.z);

    // noJump: the live-fight trial uses Space to parry while he walks.
    const jump = !this.frozen && !this.noJump && !this.crouching && !this.swimming && this.input.pressed('jump');
    this.body.move({ x: this.velocity.x, z: this.velocity.z }, dt, jump);
    if (this.body.landed) { this.land(this.body.landed); this.body.landed = 0; }

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.15) {
      const want = Math.atan2(this.velocity.x, this.velocity.z);
      let delta = ((want - this.facing + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (delta < -Math.PI) delta += Math.PI * 2;
      this.facing += delta * Math.min(1, move.turnRate * dt);
    }

    this.chooseAnimation(speed);
    this.secondaryMotion(dt, speed);
    this.waterEffects(dt, speed);
  }

  /**
   * A hard landing (playbook game-feel: every action gets feedback): a dust puff scaled by the fall
   * speed, a footstep (onLand, set by main.js) and a short squash drawn in render(). Tuning:
   * physics.json character.land.
   */
  land(speed) {
    const L = move.land;
    if (!L || speed < L.fromSpeed || this.depth > WADE.from) return;
    const k = Math.min(1, (speed - L.fromSpeed) / Math.max(1e-3, L.fullSpeed - L.fromSpeed));
    if (this.vfx) this.vfx.burst(new THREE.Vector3(this.curr.x, this.curr.y + 0.05, this.curr.z), 'dust', Math.round(L.dust + (L.dustMax - L.dust) * k));
    this.squash = L.squash * (0.5 + 0.5 * k);
    this.squashFor = L.squashTime;
    this.squashLeft = L.squashTime;
    this.landings = (this.landings ?? 0) + 1;
    this.onLand?.(speed);
  }

  /** Splashes and ripple rings round his legs while he wades or swims. */
  waterEffects(dt, speed) {
    this.pitch += ((this.swimming && speed > 0.3 ? SWIM.pitch : 0) - this.pitch) * Math.min(1, dt * 4);
    if (!this.vfx || this.depth <= WADE.from || speed < 0.5) return;
    const at = new THREE.Vector3(this.curr.x, this.surface + 0.05, this.curr.z);
    this.splashIn -= dt;
    this.rippleIn -= dt;
    if (this.splashIn <= 0) { this.vfx.burst(at, 'water', WADE.splashCount); this.splashIn = WADE.splashEvery; this.splashes += 1; }
    if (this.rippleIn <= 0) { this.vfx.ripple(at, WADE.ripple, WADE.rippleColor); this.rippleIn = WADE.rippleEvery; }
  }

  /** After physics.step(): record where the body actually ended up, for interpolation. */
  afterStep() {
    this.prev.copy(this.curr);
    const f = this.body.feet;
    // The body walks the river bed; in deep water he is drawn floating, feet `float` m down.
    const w = waterAt(this.field, f.x, f.z);
    this.curr.set(f.x, Math.max(f.y, w.surface - SWIM.float), f.z);
  }

  chooseAnimation(speed) {
    const a = look.animation;
    // pose: a clip someone else holds him in (the live fight's roll and knockdown).
    if (this.pose) { this.anim.set(this.pose.clip, this.pose.opts); return; }
    if (this.swimming) {
      // Paddling: the walk clip, slow, pitched forward (see waterEffects); treading water at rest.
      this.anim.set(speed > a.walkThreshold ? 'walk' : 'idle', { speed: SWIM.paddleRate });
    } else if (!this.body.grounded && Math.abs(this.body.velocityY) > 1.5) {
      this.anim.set(this.body.velocityY > 0 ? 'jump' : 'fall');
    } else if (this.crouching) {
      if (speed > a.walkThreshold) this.anim.set('stalk', { speed: speed / a.stalkSpeed });
      else this.anim.set('crouch');
    } else if (speed > (a.walkSpeed + a.runSpeed) / 2) {
      this.anim.set('run', { speed: speed / a.runSpeed });
    } else if (speed > a.walkThreshold) {
      this.anim.set('walk', { speed: Math.max(0.5, speed / a.walkSpeed) });
    } else {
      this.anim.set('idle');
    }
  }

  /** Scarf trails and flutters with speed; the lantern is a damped pendulum pushed by acceleration. */
  secondaryMotion(dt, speed) {
    const lag = sec.scarfRest + Math.min(1.2, speed * sec.scarfLag * 0.2);
    this.scarf.forEach((bone, i) => {
      const flutter = Math.sin(this.time * (7 + i * 2.3) + i) * sec.scarfFlutter * Math.min(1, speed / 4 + 0.15) * (i + 1) * 0.5;
      bone.rotation.set(-lag * (0.5 + i * 0.25), 0, flutter);
    });

    const accel = this.velocity.clone().sub(this.lastVelocity).divideScalar(Math.max(dt, 1e-4));
    this.lastVelocity.copy(this.velocity);
    // Into the rig's local frame, so "forward" swing follows facing.
    const cos = Math.cos(-this.facing);
    const sin = Math.sin(-this.facing);
    const localX = accel.x * cos - accel.z * sin;
    const localZ = accel.x * sin + accel.z * cos;
    const force = new THREE.Vector2(localZ * sec.lanternSwing * 0.05, -localX * sec.lanternSwing * 0.05);
    this.lanternVel.addScaledVector(this.lanternAngle, -sec.lanternStiffness * dt);
    this.lanternVel.addScaledVector(force, dt * 10);
    this.lanternVel.multiplyScalar(Math.exp(-sec.lanternDamping * dt));
    this.lanternAngle.addScaledVector(this.lanternVel, dt);
    this.lanternAngle.clampScalar(-0.8, 0.8);
    this.lantern.rotation.set(this.lanternAngle.x, 0, this.lanternAngle.y);
  }

  /** Once per rendered frame. */
  render(alpha, frameDt, night) {
    const p = this.prev.clone().lerp(this.curr, alpha);
    this.rig.group.position.copy(p);
    this.rig.group.rotation.y = this.facing;
    this.rig.group.rotation.x = this.pitch;
    // Landing squash: down then back up, keeping volume (wider while shorter).
    this.baseScale ??= this.rig.group.scale.x;
    let sq = 0;
    if (this.squashLeft > 0) { this.squashLeft = Math.max(0, this.squashLeft - frameDt); sq = this.squash * Math.sin(Math.PI * (this.squashLeft / this.squashFor)); }
    this.rig.group.scale.set(this.baseScale * (1 + sq * 0.5), this.baseScale * (1 - sq), this.baseScale * (1 + sq * 0.5));
    this.anim.update(frameDt);
    this.rig.setBond(this.bondLevel, night);
    if (!this.cameraLocked) this.cam.update(frameDt, p, this.velocity);
  }
}

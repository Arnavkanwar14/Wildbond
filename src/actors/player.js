// The apprentice, under the player's control: camera-relative movement on Rapier's character
// controller, walk/run/crouch-stalk/jump, animation chosen from actual velocity, and
// secondary motion on the scarf and lantern driven by how the body really moves.
import * as THREE from 'three/webgpu';
import tuning from '../../data/physics.json';
import look from '../../data/apprentice.json';
import { buildApprentice } from '../art/apprentice.js';
import { Animator } from '../anim/animator.js';
import { FollowCamera } from './followCamera.js';

const move = tuning.character;
const sec = look.secondary;

export class Player {
  constructor({ scene, physics, input, field, camera, spawn }) {
    this.input = input;
    this.physics = physics;
    this.field = field;

    const y = field.heightAt(spawn[0], spawn[1]);
    this.body = physics.createCharacter({ x: spawn[0], y: y + 0.1, z: spawn[1] });

    this.rig = buildApprentice();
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
    const top = this.crouching ? move.crouchSpeed : sprint ? move.runSpeed : move.walkSpeed;
    const target = wish.multiplyScalar(top * magnitude);

    const accel = move.acceleration * (this.body.grounded ? 1 : move.airControl);
    const dv = target.sub(this.velocity);
    const maxStep = accel * dt;
    if (dv.length() > maxStep) dv.setLength(maxStep);
    this.velocity.add(dv);

    const jump = !this.frozen && !this.crouching && this.input.pressed('jump');
    this.body.move({ x: this.velocity.x, z: this.velocity.z }, dt, jump);

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.15) {
      const want = Math.atan2(this.velocity.x, this.velocity.z);
      let delta = ((want - this.facing + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (delta < -Math.PI) delta += Math.PI * 2;
      this.facing += delta * Math.min(1, move.turnRate * dt);
    }

    this.chooseAnimation(speed);
    this.secondaryMotion(dt, speed);
  }

  /** After physics.step(): record where the body actually ended up, for interpolation. */
  afterStep() {
    this.prev.copy(this.curr);
    const f = this.body.feet;
    this.curr.set(f.x, f.y, f.z);
  }

  chooseAnimation(speed) {
    const a = look.animation;
    if (!this.body.grounded && Math.abs(this.body.velocityY) > 1.5) {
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
    this.anim.update(frameDt);
    this.rig.setBond(this.bondLevel, night);
    if (!this.cameraLocked) this.cam.update(frameDt, p, this.velocity);
  }
}

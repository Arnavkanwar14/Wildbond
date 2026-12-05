// Render interpolation for actors the simulation moves in fixed steps (UPGRADE-PLAN R1).
// The loop runs at timing.simHz; a 120-144 Hz screen draws 2-3 frames per step, so an object
// placed only in the step stood still for those frames and then jumped (judder). The apprentice
// already draws between his last two step positions (player.js); this does the same for any
// other actor's group (playbook camera-systems/physics-tuning: follow interpolated transforms).
//
//   const s = new Smooth(group);   s.stepped() after the step placed the group;   s.draw(alpha) each frame.
// draw() only acts if stepped() ran in the latest sim step (smoothClock.step, counted by main.js),
// so a group another system drives meanwhile (a battle arena, the live fight's poses) is left alone.
import * as THREE from 'three/webgpu';
import timing from '../../data/timing.json';

export const smoothClock = { step: 0, enabled: true };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Smooth {
  constructor(obj) {
    this.obj = obj;
    this.prev = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.prevYaw = 0;
    this.toYaw = 0;
    this.at = -1;
  }

  /** Call after the sim step has placed the group: its pose becomes the newest end of the blend. */
  stepped() {
    const o = this.obj;
    if (this.at < 0 || this.at < smoothClock.step - 1) { this.to.copy(o.position); this.toYaw = o.rotation.y; }
    this.prev.copy(this.to);
    this.prevYaw = this.toYaw;
    this.to.copy(o.position);
    this.toYaw = o.rotation.y;
    if (this.prev.distanceTo(this.to) > timing.interpSnap) { this.prev.copy(this.to); this.prevYaw = this.toYaw; }
    this.at = smoothClock.step;
  }

  /** Draws the group `alpha` of the way from the previous step's pose to the latest one. */
  draw(alpha) {
    if (this.at !== smoothClock.step) return;
    const o = this.obj;
    if (!smoothClock.enabled) { o.position.copy(this.to); o.rotation.y = this.toYaw; return; }
    o.position.lerpVectors(this.prev, this.to, alpha);
    o.rotation.y = this.prevYaw + wrap(this.toYaw - this.prevYaw) * alpha;
  }
}

// The active companion: it trots a little behind and to the side of the apprentice, speeds
// up to keep pace, sits still when you stop, and teleports back if it is ever left far behind
// (after a fast-travel, or when it cannot follow across water).
import { blocked } from './obstacle.js';
import { polylineDistance } from '../world/heightfield.js';
import WATER from '../../data/water.json';
import * as THREE from 'three/webgpu';
import { takeCreature, releaseCreature, creatureExtent } from '../art/creatures.js';
import { Animator } from '../anim/animator.js';

// bigFrom: a companion longer than this (m, at its in-game scale) walks ALONGSIDE instead of
// behind - a full-size final form trailing behind the apprentice stood right between him and the
// follow camera and filled the screen (FINALS-PLAN F5; Arnav chose full-size followers).
const FOLLOW = { back: 1.7, side: 0.9, catchUp: 2.6, maxSpeed: 8.5, teleport: 24, settle: 0.45, maxWade: 0.12, bigFrom: 0.9 };

export class Companion {
  constructor({ scene, field, player, speciesId, physics = null }) {
    this.physics = physics;
    this.scene = scene;
    this.field = field;
    this.player = player;
    this.setSpecies(speciesId);
  }

  /** A null species means no companion yet (before the egg hatches). */
  setSpecies(speciesId) {
    if (this.built) {
      this.anim.mixer.stopAllAction();
      releaseCreature(this.built);
    }
    this.speciesId = speciesId;
    this.built = null;
    if (!speciesId) return;
    this.built = takeCreature(speciesId);
    this.size = creatureExtent(this.built) * (this.built.spec?.scale || 1);
    this.anim = new Animator(this.built.group, this.built.clips, 0.2);
    this.anim.set('idle');
    this.scene.add(this.built.group);
    this.position = this.slot();
    this.facing = this.player.facing;
    this.speed = 0;
    this.time = 0;
    this.place();
  }

  /** How deep the water is at a point, 0 on dry land. */
  wade(x, z) {
    const river = this.field.cfg.river;
    const { d, along } = polylineDistance(x, z, river.points);
    // The water mesh overhangs the banks (water.json overhang), so the visible edge is wider
    // than halfWidth; a companion "on the bank" by the narrow test still stood in the shallows.
    if (d > river.halfWidth + WATER.overhang) return 0;
    return Math.max(0, this.field.riverSurfaceAt(along) - this.field.heightAt(x, z));
  }

  /**
   * The point the companion wants to be at: behind the apprentice's shoulder - but on the other
   * shoulder, or straight behind, if that one is standing in the river up to its chin.
   */
  slot() {
    const f = this.player.facing;
    const p = this.player.position;
    // A big companion comes up level with the apprentice and further out to the side.
    const big = Math.max(0, (this.size || 0) - FOLLOW.bigFrom);
    const back = Math.max(0.3, FOLLOW.back - big * 0.9);
    // `size` is nose-to-tail length (2.9 m for Lunavore), not width: a gentle slope keeps it in
    // shot - 1.4 x put it 3.7 m out, beside the camera and out of frame.
    const out = FOLLOW.side + big * 0.6;
    const at = (side) => new THREE.Vector3(
      p.x - Math.sin(f) * back + Math.cos(f) * out * side,
      0,
      p.z - Math.cos(f) * back - Math.sin(f) * out * side,
    );
    // Straight behind is the camera's line of sight: only small companions may use it.
    for (const side of big > 0 ? [1, -1] : [1, -1, 0]) {
      const spot = at(side);
      if (this.wade(spot.x, spot.z) <= FOLLOW.maxWade) return spot;
    }
    return at(0);
  }

  place() {
    this.position.y = this.field.heightAt(this.position.x, this.position.z);
    this.built.group.position.copy(this.position);
    this.built.group.rotation.y = this.facing;
  }

  update(dt) {
    if (!this.built) return;
    this.time += dt;
    const target = this.slot();
    const to = target.clone().sub(this.position).setY(0);
    const dist = to.length();

    if (dist > FOLLOW.teleport) {
      this.position.copy(target);
      this.speed = 0;
    } else {
      const want = dist < FOLLOW.settle ? 0 : Math.min(FOLLOW.maxSpeed, (dist - FOLLOW.settle) * FOLLOW.catchUp);
      this.speed += (want - this.speed) * Math.min(1, dt * 6);
      if (dist > 0.01 && this.speed > 0.05) {
        const step = Math.min(dist, this.speed * dt);
        const heading = Math.atan2(to.x, to.z);
        // Walls: slide along them (try the heading turned either way) rather than through.
        const free = [0, 0.7, -0.7, 1.4, -1.4].map((d) => heading + d)
          .find((h) => !blocked(this.physics, this.field, this.position.x, this.position.z, h, step));
        if (free !== undefined) {
          this.position.x += Math.sin(free) * step;
          this.position.z += Math.cos(free) * step;
        }
        let d = ((heading - this.facing + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (d < -Math.PI) d += Math.PI * 2;
        this.facing += d * Math.min(1, dt * 8);
      } else {
        // Settled: turn to face the same way the apprentice faces.
        let d = ((this.player.facing - this.facing + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (d < -Math.PI) d += Math.PI * 2;
        this.facing += d * Math.min(1, dt * 2);
      }
    }
    this.place();

    if (this.speed > 3.4 && this.anim.has('run')) this.anim.set('run', { speed: Math.max(0.7, this.speed / 5) });
    else if (this.speed > 0.2) this.anim.set('walk', { speed: Math.max(0.6, this.speed / 1.4) });
    else this.anim.set('idle');
    this.anim.update(dt);
    this.built.secondary(this.time, this.speed);
  }
}

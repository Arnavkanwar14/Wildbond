// Third-person camera: orbits the apprentice on mouse or right stick, zooms on the wheel,
// pulls in when terrain or a tree would come between the camera and the character, and
// never dips under the ground.
import * as THREE from 'three/webgpu';
import cfg from '../../data/camera.json';

export class FollowCamera {
  constructor(camera, input, physics, field) {
    this.camera = camera;
    this.input = input;
    this.physics = physics;
    this.field = field;
    this.yaw = 0;             // camera south of the apprentice, looking north over the valley
    this.pitch = cfg.pitch;
    this.distance = cfg.distance;
    this.current = new THREE.Vector3();
    this.focus = new THREE.Vector3();
    this.initialised = false;
    this.exclude = null;
    this.autoFollow = true;           // settings: Camera follows you
    this.lastLook = -Infinity;        // performance.now() of the last mouse/stick look input
    this.recentred = 0;               // radians of yaw the auto-follow has turned (for checks)
  }

  /** Forward on the ground plane, for camera-relative movement. */
  groundForward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  groundRight() {
    return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  /** Reads look input. Call once per simulation step. */
  readInput() {
    const look = this.input.consumeLook();
    if (look.x || look.y) this.lastLook = performance.now();
    this.yaw -= look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.y, cfg.minPitch, cfg.maxPitch);
    if (look.wheel) {
      this.lastLook = performance.now(); // a zoom is the player's choice too: the live fight's framing waits
      this.distance = THREE.MathUtils.clamp(this.distance + look.wheel * cfg.zoomStep, cfg.minDistance, cfg.maxDistance);
    }
  }

  /**
   * After the player stops steering the camera, ease it round behind the way he is going (and
   * the pitch back to its rest), the way most third-person games do; never against live input.
   */
  recentre(dt, velocity) {
    const R = cfg.recentre;
    if (!this.autoFollow || !velocity || performance.now() - this.lastLook < R.after * 1000) return;
    if (Math.hypot(velocity.x, velocity.z) < R.minSpeed) return;
    const want = Math.atan2(-velocity.x, -velocity.z);
    let d = ((want - this.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) > R.maxAngle) return;   // running back toward the camera: leave it
    const step = d * (1 - Math.exp(-R.rate * dt));
    this.yaw += step;
    this.recentred += Math.abs(step);
    this.pitch += (cfg.pitch - this.pitch) * (1 - Math.exp(-R.pitchRate * dt));
  }

  /** Moves the camera for one rendered frame. */
  update(frameDt, target, velocity) {
    // A framed shot (the dialogue close-up): ease to it and look at its subject.
    if (this.shot) {
      const k = 1 - Math.exp(-this.shot.ease * frameDt);
      this.current.lerp(this.shot.pos, k);
      this.lookAtNow = (this.lookAtNow ?? this.focus.clone()).lerp(this.shot.look, k);
      this.camera.position.copy(this.current);
      this.camera.lookAt(this.lookAtNow);
      return;
    }
    this.lookAtNow = null;
    this.focus.set(target.x, target.y + cfg.shoulderHeight, target.z);
    if (velocity) this.focus.addScaledVector(velocity, cfg.lookAhead);
    this.recentre(frameDt, velocity);

    // Direction from focus toward the camera.
    const back = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );

    let distance = this.distance;
    const hit = cfg.castRadius > 0
      ? this.physics.sphereCast(this.focus, back, this.distance + cfg.collisionPadding, cfg.castRadius, this.exclude)
      : this.physics.ray(this.focus, back, this.distance + cfg.collisionPadding, this.exclude);
    // Tried and rejected (2026-10-11): a three-ray fan (centre plus two 0.45 m side rays) to
    // catch trunks that slip past the centre line. It made the camera squeeze at every nearby
    // trunk in Mossglen, i.e. a near top-down view through the whole forest - far worse than the
    // occasional trunk in frame. One ray it stays.
    // Never closer than minDistance: a slope right behind the apprentice used to pull the camera
    // to 1 m, which is inside him (the screen filled with his shoulder on the Cinder Steps).
    if (hit) distance = Math.max(cfg.minDistance, hit.distance - cfg.collisionPadding);

    const desired = this.focus.clone().addScaledVector(back, distance);
    // Pushed in, the camera climbs and looks down over his head instead of through it.
    const squeeze = 1 - Math.min(1, (distance - cfg.minDistance) / Math.max(0.001, this.distance - cfg.minDistance));
    desired.y += squeeze * cfg.closeLift;
    const floor = this.field.heightAt(desired.x, desired.z) + cfg.groundClearance;
    if (desired.y < floor) desired.y = floor;

    if (!this.initialised) {
      this.current.copy(desired);
      this.initialised = true;
    } else {
      // Frame-rate independent smoothing toward the desired point.
      const k = 1 - Math.exp(-cfg.positionSharpness * frameDt);
      this.current.lerp(desired, k);
      // Never let smoothing drag the camera back through an obstacle.
      if (hit) this.current.copy(desired);
    }
    this.camera.position.copy(this.current);
    this.camera.lookAt(this.focus);
  }
}

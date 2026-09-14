// A free-flying camera for looking at the valley before there is a character to walk it.
// Stays in the build as a debug tool (F toggles it once the player exists).
import * as THREE from 'three/webgpu';

export class FlyCam {
  constructor(camera, input, field) {
    this.camera = camera;
    this.input = input;
    this.field = field;
    this.yaw = 0;
    this.pitch = -0.25;
    this.speed = 28;
    this.velocity = new THREE.Vector3();
    this.clearance = 1.2;
  }

  /** Frames a zone from outside it, looking at its centre. */
  frameZone(zone, distance = 1.35, height = 0.55) {
    const [cx, cz] = zone.centre;
    const r = Math.max(...zone.radius) * distance;
    // Approach from the valley's middle so the rim is behind the subject, not the camera.
    const toward = new THREE.Vector2(-cx, -cz);
    if (toward.lengthSq() < 1) toward.set(0, 1);
    toward.normalize();
    const x = cx + toward.x * r;
    const z = cz + toward.y * r;
    const ground = this.field.heightAt(cx, cz);
    const y = Math.max(this.field.heightAt(x, z) + 6, ground + r * height);
    this.lookFrom(new THREE.Vector3(x, y, z), new THREE.Vector3(cx, ground + 2, cz));
  }

  lookFrom(position, target) {
    this.camera.position.copy(position);
    // Close-ups sit below the free-flight floor; keep the height they were placed at, or the
    // floor lifts the camera and the subject drops out of the bottom of the frame.
    this.clearance = THREE.MathUtils.clamp(position.y - this.field.heightAt(position.x, position.z), 0.05, 1.2);
    const d = target.clone().sub(position).normalize();
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
    this.apply();
  }

  apply() {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  update(dt) {
    const look = this.input.consumeLook();
    this.yaw -= look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y, -1.45, 1.45);
    if (look.wheel) this.speed = THREE.MathUtils.clamp(this.speed * (look.wheel > 0 ? 0.8 : 1.25), 4, 240);
    this.apply();

    const move = this.input.moveAxis();
    const up = (this.input.held('jump') ? 1 : 0) - (this.input.held('crouch') ? 1 : 0);
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation);
    const right = new THREE.Vector3(1, 0, 0).applyEuler(this.camera.rotation);
    const target = forward.multiplyScalar(move.y).add(right.multiplyScalar(move.x)).add(new THREE.Vector3(0, up, 0));
    const boost = this.input.held('sprint') ? 3.5 : 1;
    target.multiplyScalar(this.speed * boost);
    this.velocity.lerp(target, 1 - Math.exp(-dt * 8));
    this.camera.position.addScaledVector(this.velocity, dt);

    const floor = this.field.heightAt(this.camera.position.x, this.camera.position.z) + this.clearance;
    if (this.camera.position.y < floor) this.camera.position.y = floor;
  }
}

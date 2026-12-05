// Rapier, wrapped to exactly what the game needs: a terrain heightfield, static colliders for
// props, ray queries, and a kinematic character controller that handles slopes and steps.
import RAPIER from '@dimforge/rapier3d-compat';
import tuning from '../../data/physics.json';

const RAY_NUDGE = 0.0137;

export async function createPhysics() {
  await RAPIER.init();
  return new Physics(new RAPIER.World({ x: 0, y: tuning.gravity, z: 0 }));
}

export class Physics {
  constructor(world) {
    this.world = world;
    this.RAPIER = RAPIER;
  }

  /**
   * Adds the valley as a Rapier heightfield. Rapier stores heights column-major, and which
   * grid axis it treats as rows is easy to get backwards - so both layouts are tried and the
   * one whose ray hits agree with the heightfield's own sampler is kept. A wrong layout would
   * silently mirror every hill across the diagonal.
   */
  addTerrain(field, segments) {
    const heights = field.resample(segments);
    const v = segments + 1;
    const scale = { x: field.size, y: 1, z: field.size };

    const layouts = {
      rowsAlongZ: (r, c) => heights[r * v + c],   // matrix[row=z][col=x]
      rowsAlongX: (r, c) => heights[c * v + r],   // transposed
    };

    for (const [name, get] of Object.entries(layouts)) {
      const matrix = new Float32Array(v * v);
      // Column-major: element (row, col) lives at col * nrows + row.
      for (let col = 0; col < v; col += 1) {
        for (let row = 0; row < v; row += 1) matrix[col * v + row] = get(row, col);
      }
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.heightfield(segments, segments, matrix, scale).setFriction(0.8),
        body,
      );
      // Rapier 0.20 has no separate scene-query update: rays only see a new collider after
      // a step. Without this every self-test ray misses and boot fails.
      this.world.step();
      const error = this.terrainError(field);
      if (error <= tuning.terrainSelfTestTolerance) {
        this.terrain = { body, collider, layout: name, error };
        return this.terrain;
      }
      this.world.removeRigidBody(body);
    }
    throw new Error('terrain heightfield layout could not be matched to the height sampler');
  }

  /** Largest disagreement between a downward ray and the analytic height, at asymmetric points. */
  terrainError(field) {
    const probes = [[-150, 66], [108, -100], [142, 92], [-64, -82], [18, 150], [116, -60], [-30, 180]];
    let worst = 0;
    for (const [x, z] of probes) {
      const hit = this.groundY(x, z, 400);
      if (hit === null) return Infinity;
      worst = Math.max(worst, Math.abs(hit - field.heightAt(x, z)));
    }
    return worst;
  }

  /** Height of the first solid surface below (x, fromY, z), or null. */
  groundY(x, z, fromY = 300, exclude = null) {
    // A vertical ray that lands exactly on a heightfield vertex can miss outright (measured:
    // 4 of 7 on-grid probes missed, 0 of 400 random ones did). A sub-centimetre nudge off
    // the grid lines removes the degenerate case without moving the answer.
    const ray = new RAPIER.Ray({ x: x + RAY_NUDGE, y: fromY, z: z + RAY_NUDGE }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, fromY + 500, true, undefined, undefined, exclude);
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /** Any ray; returns { point, normal, distance } or null. */
  ray(origin, dir, maxDistance, exclude = null) {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRayAndGetNormal(ray, maxDistance, true, undefined, undefined, exclude);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return {
      distance: t,
      point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t },
      normal: hit.normal,
    };
  }

  /** A sphere swept along `dir`; returns { distance } of the first contact, or null. */
  sphereCast(origin, dir, maxDistance, radius, exclude = null) {
    if (this.castBall?.radius !== radius) this.castBall = new RAPIER.Ball(radius);
    const hit = this.world.castShape(origin, { x: 0, y: 0, z: 0, w: 1 }, dir, this.castBall, 0, maxDistance, false, undefined, undefined, exclude);
    return hit ? { distance: hit.time_of_impact } : null;
  }

  addBox({ x, y, z }, { hx, hy, hz }, rotationY = 0) {
    const q = { x: 0, y: Math.sin(rotationY / 2), z: 0, w: Math.cos(rotationY / 2) };
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation(q));
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz), body);
  }

  addCylinder({ x, y, z }, halfHeight, radius) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(halfHeight, radius), body);
  }

  remove(collider) {
    const body = collider.parent();
    if (body) this.world.removeRigidBody(body);
    else this.world.removeCollider(collider, true);
  }

  createCharacter(position) {
    return new Character(this, position);
  }

  step(dt) {
    this.world.timestep = dt;
    this.world.step();
  }
}

/** A capsule moved by Rapier's kinematic character controller. */
export class Character {
  constructor(physics, { x, y, z }) {
    const c = tuning.character;
    this.physics = physics;
    this.cfg = c;
    const world = physics.world;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + c.halfHeight + c.radius, z),
    );
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(c.halfHeight, c.radius), this.body);
    this.controller = world.createCharacterController(c.offset);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.setMaxSlopeClimbAngle((c.maxSlopeClimbDeg * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((c.minSlopeSlideDeg * Math.PI) / 180);
    this.controller.enableAutostep(c.autostepHeight, c.autostepMinWidth, false);
    this.controller.enableSnapToGround(c.snapToGround);
    this.controller.setSlideEnabled(true);
    this.velocityY = 0;
    this.grounded = false;
  }

  /** Feet position (bottom of the capsule). */
  get feet() {
    const t = this.body.translation();
    return { x: t.x, y: t.y - this.cfg.halfHeight - this.cfg.radius, z: t.z };
  }

  /**
   * Moves by a horizontal velocity for one step, applying gravity and an optional jump.
   * @param {{x:number,z:number}} horizontal metres per second
   */
  move(horizontal, dt, jump = false) {
    // Jump buffer + coyote time (data/physics.json): a slightly early press, or one just after
    // stepping off an edge, still jumps. velocityY <= 0 keeps a rising jump from firing twice.
    this.sinceGround = this.grounded ? 0 : (this.sinceGround ?? 0) + dt;
    this.jumpHeld = jump ? (this.cfg.jumpBuffer ?? 0) + dt : Math.max(0, (this.jumpHeld ?? 0) - dt);
    if (this.jumpHeld > 0 && this.sinceGround <= (this.cfg.coyoteTime ?? 0) && this.velocityY <= 0) {
      this.velocityY = this.cfg.jumpVelocity;
      this.jumpHeld = 0;
      this.sinceGround = Infinity;
    }
    this.velocityY += tuning.gravity * dt;
    if (this.grounded && this.velocityY < 0) this.velocityY = Math.max(this.velocityY, -2);

    const desired = { x: horizontal.x * dt, y: this.velocityY * dt, z: horizontal.z * dt };
    this.controller.computeColliderMovement(this.collider, desired);
    const m = this.controller.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.controller.computedGrounded();
    // landed: the downward speed of this step's touchdown (m/s), read and cleared by the player.
    if (this.grounded && !wasGrounded && this.velocityY < 0) this.landed = -this.velocityY;
    if (this.grounded && this.velocityY < 0) this.velocityY = 0;

    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
    return { moved: m, grounded: this.grounded };
  }

  teleport({ x, y, z }) {
    const p = { x, y: y + this.cfg.halfHeight + this.cfg.radius, z };
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
    this.velocityY = 0;
  }
}

// Where a battle stands. The fight happens where the encounter did: two creatures face each other
// on the line from the apprentice to the wild creature, the apprentice waits behind their own,
// and a side-on camera frames both with a slow drift, a punch on every hit and a hit-stop that
// freezes the creatures for a beat.
import * as THREE from 'three/webgpu';
import { takeCreature, releaseCreature, creatureExtent } from '../art/creatures.js';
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
  constructor(game) {
    const { gfx, field, physics, village, forest } = game;
    this.game = game;
    this.village = village;
    this.forest = forest;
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
    // Battle size: small species are scaled up so a moth reads as a fighter, not a speck.
    // Measured from the mesh itself: `height` includes a flyer's hover gap, and a moth whose
    // height read 0.9 m was a 0.3 m speck.
    const size = clamp(L.minHeight / Math.max(0.05, creatureExtent(built)), 1, L.maxScale);
    this.sides[side] = { built, anim, size, pop: 0, vanish: -1, time: Math.random() * 5 };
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
    const heightOf = (side) => (this.sides[side] ? this.sides[side].built.height * this.sides[side].size : 0.6);
    const allyH = heightOf('ally');
    const foeH = heightOf('foe');
    this.axis = axis;
    this.side = new THREE.Vector3().crossVectors(axis, UP).normalize();
    this.tall = Math.max(allyH, foeH);
    this.gap = clamp(L.gapBase + ((allyH + foeH) / 2) * L.gapPerHeight, L.gapMin, L.gapMax);
    const centre = this.clearSpot(playerPos.clone().add(wildPos).multiplyScalar(0.5), axis);
    this.spots = {
      ally: this.ground(centre.clone().addScaledVector(axis, -this.gap / 2)),
      foe: this.ground(centre.clone().addScaledVector(axis, this.gap / 2)),
    };
    this.centre = this.spots.ally.clone().lerp(this.spots.foe, 0.5);
    // Behind the ally and away from the camera, so the apprentice never blocks the fight. A long
    // creature reaches back past its spot by about half its length (a final form's tail is
    // metres long - Salamagnus's 3.4 m body ran through him), so he steps back and out by that.
    const ally = this.sides.ally;
    const reach = ally ? creatureExtent(ally.built) * (ally.built.spec?.scale || 1) * ally.size * 0.5 : 0;
    const extra = Math.max(0, reach - 0.8);
    this.apprentice = this.ground(this.spots.ally.clone().addScaledVector(axis, -(L.apprenticeBack + extra)).addScaledVector(this.side, -(L.apprenticeSide + extra * 0.5)));
    this.facing = { ally: Math.atan2(axis.x, axis.z), foe: Math.atan2(-axis.x, -axis.z) };
    this.place('ally');
    this.place('foe');
    this.aim();
    this.time = 0;
    this.camInit = false;
    this.anchor();
  }

  /**
   * Moves the arena's centre off buildings: the nearest point (tried in rings around the
   * encounter) with no house footprint within `L.clearRadius` and a camera line that is clear.
   */
  clearSpot(centre, axis) {
    const houses = this.village?.footprints ?? [];
    const trees = (this.forest?.placements ?? []).filter((t) => t.variant !== 'bush');
    const nearHouse = (p) => houses.some((h) => {
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      const c = Math.cos(h.yaw);
      const s = Math.sin(h.yaw);
      const lx = Math.abs(dx * c - dz * s) - h.hw;
      const lz = Math.abs(dx * s + dz * c) - h.hd;
      return Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) < L.clearRadius;
    });
    const nearTree = (p, r) => trees.some((t) => Math.hypot(p.x - t.x, p.z - t.z) < r);
    // Small props (stalls, barrels, lamps, signposts): each a circle round its underside.
    const props = (this.game.placed ?? []).filter((o) => L.propKinds.includes(o.kind)).map((o) => {
      const [cx, cz] = o.points[0];
      return { x: cx, z: cz, r: Math.max(...o.points.map(([x, z]) => Math.hypot(x - cx, z - cz))) };
    });
    const nearProp = (p) => props.some((o) => Math.hypot(p.x - o.x, p.z - o.z) < o.r + L.propClear);
    // The arena and the camera's spot (and the line between) must be free of houses and trees.
    const cam = (p) => p.clone().addScaledVector(this.cameraOut(axis), this.cameraDistance());
    const blocked = (p) => {
      const c = cam(p);
      const mid = p.clone().lerp(c, 0.5);
      return nearHouse(p) || nearHouse(c) || nearTree(p, L.treeClear) || nearTree(mid, L.treeClear) || nearTree(c, L.treeClear)
        || [0.25, 0.5, 0.75, 1].some((k) => nearProp(p.clone().lerp(c, k)));
    };
    if (!blocked(centre)) return centre;
    const side = this.side;
    for (let ring = 1; ring <= L.clearRings; ring += 1) {
      for (let k = 0; k < 12; k += 1) {
        const a = (k / 12) * Math.PI * 2;
        const p = centre.clone().addScaledVector(axis, Math.cos(a) * ring * L.clearStep).addScaledVector(side, Math.sin(a) * ring * L.clearStep);
        if (!blocked(p)) return p;
      }
    }
    return centre;
  }

  /**
   * The camera's resting place: a three-quarter view from the ally's side, so the ally is near
   * the lower left and the foe faces the camera across the arena; pulled in if something is in
   * the way.
   */
  cameraDistance() { return C.distanceBase + this.gap * C.distancePerGap + this.tall * C.distancePerHeight; }

  cameraOut(axis = this.axis) {
    const yaw = THREE.MathUtils.degToRad(C.yawDeg);
    return this.side.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(axis, -Math.sin(yaw));
  }

  anchor() {
    this.look = this.centre.clone().addScaledVector(this.axis, this.gap * C.towardFoe);
    this.look.y += C.lookHeight + this.tall * 0.3;
    this.base = this.look.clone().addScaledVector(this.cameraOut(), this.cameraDistance());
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

  /** A short close-up: the camera swings in low beside `side`'s creature, then eases back. */
  cut(side, seconds) {
    if (this.game.settings?.reducedMotion) return;
    const p = this.point(side, 0.5);
    const out = side === 'ally' ? -1 : 1;
    const S = stage.cut;
    this.cutShot = {
      pos: p.clone().addScaledVector(this.cameraOut(), S.distance).addScaledVector(this.axis, out * S.along).add(new THREE.Vector3(0, S.height, 0)),
      look: p.clone().addScaledVector(this.axis, -out * this.gap * 0.5),
      t: 0, dur: seconds,
    };
  }
  punch(amount) { if (!this.game.settings?.reducedMotion) this.punchAmount = Math.max(this.punchAmount, amount); }

  /** A point on a side's creature, `frac` of its height up. */
  point(side, frac = 0.5) {
    const p = this.spots[side];
    const s = this.sides[side];
    const h = s ? s.built.height * s.size : 0.6;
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
      s.built.group.scale.setScalar(scale * s.size);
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
    let pos = this.camPos;
    let look = this.look;
    const cs = this.cutShot;
    if (cs) {
      cs.t += frameDt;
      // In fast, hold, out: a bell over the cut's length.
      const k = Math.min(1, cs.t / cs.dur);
      const w = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - THREE.MathUtils.smoothstep(k, 0.7, 1));
      pos = this.camPos.clone().lerp(cs.pos, w);
      look = this.look.clone().lerp(cs.look, w);
      if (k >= 1) this.cutShot = null;
    }
    const toLook = look.clone().sub(pos).normalize();
    this.camera.position.copy(pos).addScaledVector(toLook, this.punchAmount);
    this.camera.lookAt(look);
  }

  clear() {
    this.despawn('ally');
    this.despawn('foe');
    this.spots = null;
    this.cutShot = null;
    this.stop = 0;
    this.punchAmount = 0;
  }
}

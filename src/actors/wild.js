// Wild creatures: visible, living, and each with a temperament you can read by watching.
//
// A creature grazes and wanders near its home. When it senses the apprentice - seen inside
// its sight cone, or heard close by - it takes a moment to notice, then reacts by
// temperament: flee, approach, warn then charge, charge outright, ignore, dart and return,
// or slip away. Touching it starts an encounter; reaching it unseen, from behind, is an
// ambush and earns the first move.
import { blocked } from './obstacle.js';
import { waterAt, floatY } from '../world/depth.js';
import WATER from '../../data/water.json';
import * as THREE from 'three/webgpu';
import spawns from '../../data/spawns.json';
import beh from '../../data/behaviour.json';
import { takeCreature, releaseCreature, hasDesign } from '../art/creatures.js';
import { Animator } from '../anim/animator.js';
import { mulberry32 } from '../world/noise.js';

const SIGHT = beh.sight;
const HALF_CONE = THREE.MathUtils.degToRad(SIGHT.coneDeg / 2);
const tmp = new THREE.Vector3();

function angleDelta(from, to) {
  let d = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class WildCreature {
  constructor({ scene, field, physics = null, speciesId, designId, temperament, level, position, home }) {
    this.field = field;
    this.physics = physics;
    this.speciesId = speciesId;      // who it is in the game's roster
    this.designId = designId;        // which built design renders it (a placeholder until the real one exists)
    this.temperament = temperament;
    this.t = beh.temperaments[temperament];
    this.level = level;
    this.built = takeCreature(designId);
    this.group = this.built.group;
    this.anim = new Animator(this.group, this.built.clips, 0.22);
    this.anim.set('idle');
    scene.add(this.group);

    this.position = position.clone();
    this.home = home.clone();
    this.facing = Math.random() * Math.PI * 2;
    this.speed = 0;
    this.state = 'graze';
    this.stateTime = 0;
    this.noticed = 0;          // 0..1 build-up toward noticing the player
    this.aware = false;
    this.target = null;
    this.time = Math.random() * 10;
    this.senseTimer = Math.random() * SIGHT.checkInterval;
    this.rng = mulberry32(Math.floor(Math.random() * 1e9));
    this.engaged = false;
    this.cooldown = 0;         // seconds before contact can start another encounter
    this.place();
  }

  place() {
    this.position.y = floatY(this.field, this.position.x, this.position.z, (this.built.height ?? 0.6) * WATER.swim.creatureFloat);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facing;
  }

  set(state) {
    if (state === 'react' && this.state !== 'react') this.onCall?.(this);
    if (this.state === state) return;
    this.state = state;
    this.stateTime = 0;
    this.target = null;
  }

  /** Can it perceive the player right now? Sight in the cone, or hearing close by. */
  senses(player) {
    tmp.subVectors(player.position, this.position);
    tmp.y = 0;
    const dist = tmp.length();
    const crouched = player.crouching;
    const running = Math.hypot(player.velocity.x, player.velocity.z) > 5;
    const range = SIGHT.range * (crouched ? SIGHT.crouchFactor : 1);
    const hearing = SIGHT.hearing * (running ? SIGHT.runHearingFactor : 1) * (crouched ? 0.5 : 1);
    if (dist < hearing) return { dist, seen: true };
    if (dist > range) return { dist, seen: false };
    const toPlayer = Math.atan2(tmp.x, tmp.z);
    const inCone = Math.abs(angleDelta(this.facing, toPlayer)) < HALF_CONE;
    return { dist, seen: inCone };
  }

  /** A random point near home that is walkable. */
  pickWander() {
    for (let i = 0; i < 8; i += 1) {
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * this.t.wanderRadius;
      const x = this.home.x + Math.cos(a) * r;
      const z = this.home.z + Math.sin(a) * r;
      if (this.walkable(x, z)) return new THREE.Vector3(x, 0, z);
    }
    return this.home.clone();
  }

  walkable(x, z) {
    const f = this.field;
    if (Math.abs(x) > f.half - 12 || Math.abs(z) > f.half - 12) return false;
    const n = f.normalAt(x, z);
    const slope = Math.sqrt(Math.max(0, 1 - n.y * n.y)) / Math.max(n.y, 0.01);
    if (slope > beh.slopeLimit) return false;
    // Deep water is a wall, except for creatures that swim (water.json swim.swimTypes).
    if (waterAt(f, x, z).depth > WATER.swim.depth && !WATER.swim.swimTypes.includes(this.built.spec?.type)) return false;
    const sp = f.splatAt(x, z);
    return sp.sand < 0.5 || WATER.swim.swimTypes.includes(this.built.spec?.type);
  }

  update(dt, player) {
    this.time += dt;
    this.stateTime += dt;
    const t = this.t;
    let want = 0;           // desired speed
    let goal = null;        // point to move toward
    let away = null;        // point to move away from

    this.senseTimer -= dt;
    if (this.senseTimer <= 0) {
      this.senseTimer = SIGHT.checkInterval;
      this.sensed = this.senses(player);
    }
    const sensed = this.sensed || { dist: Infinity, seen: false };
    if (sensed.seen) this.noticed = Math.min(1, this.noticed + (SIGHT.checkInterval / t.noticeTime) * 0.5);
    else this.noticed = Math.max(0, this.noticed - dt / t.calm);
    const justNoticed = !this.aware && this.noticed >= 1;
    if (justNoticed) this.aware = true;
    if (this.aware && this.noticed <= 0) this.aware = false;

    // Contact starts an encounter. Unseen and from behind is an ambush.
    if (this.cooldown > 0) this.cooldown -= dt;
    if (!this.engaged && this.cooldown <= 0 && sensed.dist < beh.engageDistance) {
      tmp.subVectors(player.position, this.position);
      const behind = Math.abs(angleDelta(this.facing, Math.atan2(tmp.x, tmp.z))) > HALF_CONE;
      this.engaged = true;
      this.onEngage?.({ creature: this, ambush: !this.aware && behind, charged: this.state === 'charge' });
    }

    switch (this.state) {
      case 'graze':
        want = 0;
        if (this.stateTime > 2 + this.rng() * 4) this.set('wander');
        if (this.aware) this.set('react');
        break;
      case 'wander':
        if (!this.target) this.target = this.pickWander();
        goal = this.target;
        want = t.walk;
        if (tmp.subVectors(this.target, this.position).setY(0).length() < 0.6 || this.stateTime > 12) this.set('graze');
        if (this.aware) this.set('react');
        break;
      case 'react':
        // The beat where it has noticed you: it stops and looks. This is the telegraph.
        want = 0;
        this.faceToward(player.position, dt * 2);
        if (this.stateTime > 0.45) this.set(this.reaction());
        break;
      case 'flee':
        away = player.position;
        want = t.run;
        if (sensed.dist > t.flee) this.set('graze');
        break;
      case 'approach':
        goal = player.position;
        want = sensed.dist > t.approachTo ? t.walk : 0;
        if (want === 0) this.faceToward(player.position, dt);
        if (this.stateTime > t.interest) { this.aware = false; this.noticed = 0; this.set('wander'); }
        break;
      case 'warn':
        want = 0;
        this.faceToward(player.position, dt * 2);
        this.group.position.y = this.position.y + Math.abs(Math.sin(this.time * 9)) * 0.05;   // a stamping hop
        if (sensed.dist < t.warnDistance * 0.55 || this.stateTime > t.warnTime && sensed.dist < t.warnDistance) this.set('charge');
        else if (sensed.dist > t.warnDistance * 1.4) { this.aware = false; this.noticed = 0; this.set('graze'); }
        break;
      case 'charge':
        goal = player.position;
        want = t.run;
        if (sensed.dist > t.chaseLimit) { this.aware = false; this.noticed = 0; this.set('wander'); }
        break;
      case 'dart':
        away = player.position;
        want = t.run;
        if (this.stateTime > 0.9) this.set('approach');
        break;
      case 'ignore':
        want = 0;
        this.faceToward(player.position, dt * 0.5);
        if (this.stateTime > 3) { this.set('graze'); }
        break;
      default:
        this.set('graze');
    }

    // Steering: toward a goal or directly away from a threat, turning at a fixed rate.
    let heading = null;
    if (goal) {
      tmp.subVectors(goal, this.position).setY(0);
      if (tmp.lengthSq() > 0.01) heading = Math.atan2(tmp.x, tmp.z);
    } else if (away) {
      tmp.subVectors(this.position, away).setY(0);
      if (tmp.lengthSq() > 0.01) heading = Math.atan2(tmp.x, tmp.z);
    }
    if (heading !== null && want > 0) {
      this.facing += THREE.MathUtils.clamp(angleDelta(this.facing, heading), -beh.turnRate * dt, beh.turnRate * dt);
    }
    this.speed += (want - this.speed) * Math.min(1, dt * 5);

    if (this.speed > 0.02) {
      const nx = this.position.x + Math.sin(this.facing) * this.speed * dt;
      const nz = this.position.z + Math.cos(this.facing) * this.speed * dt;
      if (this.walkable(nx, nz) && !blocked(this.physics, this.field, this.position.x, this.position.z, this.facing, this.speed * dt)) {
        this.position.x = nx;
        this.position.z = nz;
      } else {
        // Blocked by water, a cliff, a wall or the map edge: turn away and try a new line.
        this.facing += Math.PI * (0.5 + this.rng() * 0.5);
        if (this.state === 'wander') this.target = null;
      }
    }

    if (this.state !== 'warn') this.place();
    else { this.group.position.x = this.position.x; this.group.position.z = this.position.z; this.group.rotation.y = this.facing; }

    const clipSpeed = this.speed;
    if (clipSpeed > 3.2 && this.anim.has('run')) this.anim.set('run', { speed: Math.max(0.6, clipSpeed / 5) });
    else if (clipSpeed > 0.15) this.anim.set('walk', { speed: Math.max(0.5, clipSpeed / 1.3) });
    else this.anim.set('idle');
    this.anim.update(dt);
    this.built.secondary(this.time, this.speed);
  }

  faceToward(point, amount) {
    tmp.subVectors(point, this.position);
    const heading = Math.atan2(tmp.x, tmp.z);
    this.facing += THREE.MathUtils.clamp(angleDelta(this.facing, heading), -amount * beh.turnRate, amount * beh.turnRate);
  }

  reaction() {
    switch (this.temperament) {
      case 'skittish': case 'shy': return 'flee';
      case 'curious': return 'approach';
      case 'territorial': return 'warn';
      case 'aggressive': return 'charge';
      case 'playful': return 'dart';
      default: return 'ignore';
    }
  }

  dispose(scene) {
    scene.remove(this.group);
    this.anim.mixer.stopAllAction();
    releaseCreature(this.built);
  }
}

/** Keeps each zone near the player populated, and clears creatures the player left behind. */
export class WildSpawner {
  constructor({ scene, field, sky, physics = null }) {
    this.physics = physics;
    this.scene = scene;
    this.field = field;
    this.sky = sky;
    this.creatures = [];
    this.timer = 0;
    this.rng = mulberry32(90210);
    this.substituted = new Set();
    this.listeners = [];
    this.enabled = true;
  }

  onEngage(fn) { this.listeners.push(fn); }

  period() {
    const e = this.sky.elevation;
    if (e < -2) return 'night';
    if (e < 10) return 'dusk';
    return 'day';
  }

  /** Which built design renders a species, or null if nothing can yet. */
  design(speciesId) {
    if (hasDesign(speciesId)) return speciesId;
    const stand = spawns.placeholders[speciesId];
    if (stand && hasDesign(stand)) {
      if (!this.substituted.has(speciesId)) {
        this.substituted.add(speciesId);
        console.info(`[wild] ${speciesId} is not designed yet - using ${stand} as a stand-in`);
      }
      return stand;
    }
    return null;
  }

  update(dt, player) {
    for (const c of this.creatures) c.update(dt, player);

    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = spawns.checkInterval;

    // Despawn what is far behind.
    for (let i = this.creatures.length - 1; i >= 0; i -= 1) {
      const c = this.creatures[i];
      if (c.position.distanceTo(player.position) > spawns.despawnRadius) {
        c.dispose(this.scene);
        this.creatures.splice(i, 1);
      }
    }
    if (!this.enabled || this.creatures.length >= spawns.maxActive) return;

    // Try to add one creature to a zone within reach of the player.
    const period = this.period();
    for (let attempt = 0; attempt < spawns.attempts; attempt += 1) {
      const a = this.rng() * Math.PI * 2;
      const r = spawns.spawnRadius[0] + this.rng() * (spawns.spawnRadius[1] - spawns.spawnRadius[0]);
      const x = player.position.x + Math.cos(a) * r;
      const z = player.position.z + Math.sin(a) * r;
      const zone = this.field.zoneAt(x, z);
      const table = zone && spawns.zones[zone.id];
      if (!table) continue;
      const inZone = this.creatures.filter((c) => c.zoneId === zone.id).length;
      if (inZone >= table.max) continue;
      const choices = table.entries.filter((e) => (e.time === 'any' || e.time === period) && this.design(e.species));
      if (!choices.length) continue;
      const total = choices.reduce((s, e) => s + e.weight, 0);
      let roll = this.rng() * total;
      const entry = choices.find((e) => (roll -= e.weight) <= 0) || choices[0];
      if (entry.nearWater && this.field.splatAt(x, z).sand < 0.05 && this.field.splatAt(x, z).grass < 0.6) continue;

      const probe = new WildCreature({
        scene: this.scene, field: this.field, physics: this.physics,
        speciesId: entry.species, designId: this.design(entry.species), temperament: entry.temperament,
        level: entry.levels[0] + Math.floor(this.rng() * (entry.levels[1] - entry.levels[0] + 1)),
        position: new THREE.Vector3(x, 0, z), home: new THREE.Vector3(x, 0, z),
      });
      if (!probe.walkable(x, z)) { probe.dispose(this.scene); continue; }
      probe.zoneId = zone.id;
      probe.onEngage = (event) => { for (const fn of this.listeners) fn(event); };
      probe.onCall = (c) => this.onCall?.(c);
      this.creatures.push(probe);
      return;
    }
  }

  /** Places one creature directly: scripted encounters and checks. */
  spawnAt(speciesId, level, position, temperament = 'docile') {
    const creature = new WildCreature({
      scene: this.scene, field: this.field, physics: this.physics, speciesId, designId: this.design(speciesId), temperament, level,
      position: position.clone(), home: position.clone(),
    });
    creature.zoneId = this.field.zoneAt(position.x, position.z)?.id ?? null;
    creature.onEngage = (event) => { for (const fn of this.listeners) fn(event); };
    creature.onCall = (c) => this.onCall?.(c);
    this.creatures.push(creature);
    return creature;
  }

  /** Removes one creature (after an encounter resolves). */
  remove(creature) {
    const i = this.creatures.indexOf(creature);
    if (i >= 0) this.creatures.splice(i, 1);
    creature.dispose(this.scene);
  }
}

// The three gates (HANDOFF G3). Each blocks a road until a party creature of the right type uses
// its ability: Burn sets the Bramble Gate alight and it shrivels away, Smash cracks the Boulder
// Gate's rocks and they sink into the ground, Gust raises a wind bridge over the Gust Bridge's
// chasm that carries the apprentice across. Opened gates are stored in `game.flags.gates` and
// re-opened instantly on load.
import * as THREE from 'three/webgpu';
import {
  uniform, time, float, uv, fract, smoothstep, color, sin, mix,
} from 'three/tsl';
import cfg from '../../data/gates.json';
import spawns from '../../data/spawns.json';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Gates {
  constructor(game) {
    this.game = game;
    const { field, landmarks, forest, gfx } = game;
    this.list = field.cfg.gates.map((g) => ({ ...g, ...cfg.gates[g.id], at: V(g.position[0], field.heightAt(g.position[0], g.position[1]), g.position[1]) }));
    this.brambles = landmarks.brambles;
    this.boulders = forest.placements.filter((p) => p.gate === 'boulders');
    this.anim = null;
    this.buildWindBridge(gfx.scene, field);
  }

  flags() { return (this.game.flags.gates ??= {}); }
  isOpen(id) { return !!this.flags()[id]; }

  /** The first party creature able to open `gate`, or null. */
  opener(gate) {
    const roster = this.game.roster;
    return this.game.party.find((m) => m.hp > 0 && roster.species(m.speciesId).type === gate.type) || null;
  }

  /** Whether every gate standing in front of this one is open (the Gust Bridge is past the Boulder Gate). */
  reachable(id) { return (cfg.gates[id].requires || []).every((r) => this.isOpen(r)); }

  /**
   * What the party lacks for a gate: 'ready' (a living creature of its type in the party),
   * 'fainted', 'stored', 'find' (that type lives in a zone you can reach: `where` text) or 'none'.
   */
  need(id) {
    const g = this.game;
    const type = this.list.find((x) => x.id === id).type;
    const ofType = (m) => g.roster.species(m.speciesId).type === type;
    const alive = g.party.find((m) => ofType(m) && m.hp > 0);
    if (alive) return { kind: 'ready', who: alive, type };
    const fainted = g.party.find(ofType);
    if (fainted) return { kind: 'fainted', who: fainted, type };
    const stored = (g.storage || []).find(ofType);
    if (stored) return { kind: 'stored', who: stored, type };
    const places = this.where(type);
    return places.length ? { kind: 'find', type, places, where: places.map((p) => p.text).join(', ') } : { kind: 'none', type };
  }

  /** Where wild creatures of `type` spawn, in zones no shut gate keeps you out of. */
  where(type) {
    const g = this.game;
    const shut = new Set(this.list.filter((x) => !this.isOpen(x.id)).flatMap((x) => cfg.gates[x.id].behind || []));
    const out = [];
    for (const [zone, z] of Object.entries(spawns.zones)) {
      if (shut.has(zone)) continue;
      for (const e of z.entries) {
        const sp = g.roster.species(e.species);
        if (sp?.type !== type) continue;
        const zoneName = g.field.cfg.zones.find((x) => x.id === zone)?.name ?? zone;
        const text = cfg.text.place.replace('{species}', sp.name).replace('{zone}', zoneName).replace('{time}', cfg.text.times[e.time] ?? '');
        if (!out.some((o) => o.text === text)) out.push({ zone, species: e.species, time: e.time, text });
      }
    }
    return out;
  }

  /** Why no one can open a gate (fainted / in storage) or where its type lives; '' if neither. */
  whyText(gate) {
    const n = this.need(gate.id);
    if (n.kind === 'fainted' || n.kind === 'stored') return cfg.text[n.kind].replace('{name}', this.nameOf(n.who));
    if (n.kind === 'find') return cfg.text.where.replace('{type}', n.type[0].toUpperCase() + n.type.slice(1)).replace('{where}', n.where);
    return '';
  }

  /** The prompt when no one in the party can open a gate: its line, then why or where to look. */
  blockedText(gate) {
    const why = this.whyText(gate);
    return why ? `${gate.blocked} ${why}` : gate.blocked;
  }

  /** The gate the apprentice is standing at (closed, or the open wind bridge), with its prompt. */
  near(pos) {
    for (const g of this.list) {
      const d = Math.hypot(pos.x - g.at.x, pos.z - g.at.z);
      if (g.id === 'gustbridge') {
        const end = this.bridgeEnd(pos);
        if (end && this.isOpen(g.id)) return { gate: g, text: cfg.text.cross, can: true, end };
        if (end && !this.isOpen(g.id)) {
          const who = this.opener(g);
          return { gate: g, can: !!who, who, text: who ? cfg.text.use.replace('{name}', this.nameOf(who)).replace('{ability}', g.label) : this.blockedText(g) };
        }
        continue;
      }
      if (this.isOpen(g.id) || d > cfg.radius) continue;
      const who = this.opener(g);
      return { gate: g, can: !!who, who, text: who ? cfg.text.use.replace('{name}', this.nameOf(who)).replace('{ability}', g.label) : this.blockedText(g) };
    }
    return null;
  }

  nameOf(m) { return m.nickname || this.game.roster.species(m.speciesId).name; }

  /** Plays a gate's ability, or rides the wind bridge. Resolves when done. */
  use(n) {
    const g = n.gate;
    if (!n.can || this.anim) return Promise.resolve(false);
    const game = this.game;
    if (g.id === 'gustbridge' && this.isOpen(g.id)) return this.ride(n.end);
    game.notify(cfg.text.opened.replace('{name}', this.nameOf(n.who)).replace('{gate}', g.name), 4);
    game.sfx.play('bondFull');
    return new Promise((resolve) => {
      this.anim = { gate: g, t: 0, dur: cfg.seconds[g.id], resolve };
    });
  }

  /** Jumps straight to a gate's open state (on load, and at the end of its animation). */
  open(id) {
    this.flags()[id] = true;
    const physics = this.game.physics;
    if (id === 'brambles') {
      this.brambles.mesh.visible = false;
      for (const c of this.brambles.colliders.splice(0)) physics.remove(c);
    } else if (id === 'boulders') {
      for (const p of this.boulders) this.sink(p, 1);
      for (const p of this.boulders) if (p.collider) { physics.remove(p.collider); p.collider = null; }
    } else if (id === 'gustbridge') {
      this.bridge.visible = true;
      this.bridgeLevel.value = 1;
    }
  }

  /** Lowers a boulder by `k` of its height (0..1) by editing its instance slots. */
  sink(p, k) {
    for (const s of p.slots || []) {
      const a = s.geo.attributes.inst;
      a.setY(s.index, p.y - k * cfg.sinkDepth * p.scale);
      a.setW(s.index, p.scale * (1 - k * 0.35));
      a.needsUpdate = true;
    }
  }

  /** Sparks rise from the thorns while the party has a fire creature that could burn them. */
  embers(dt) {
    const E = cfg.embers;
    const g = this.list.find((x) => x.id === 'brambles');
    if (this.anim || this.isOpen('brambles') || Math.random() > dt * E.perSecond) return;
    const p = this.game.player.position;
    if (Math.hypot(p.x - g.at.x, p.z - g.at.z) > E.radius || !this.opener(g)) return;
    const yaw = THREE.MathUtils.degToRad(this.game.landmarks.bramblesFacing ?? 0);
    const u = (Math.random() - 0.5) * 10;
    this.game.battle.vfx.burst(g.at.clone().add(V(Math.cos(yaw) * u, 0.6 + Math.random() * 2, -Math.sin(yaw) * u)), 'fire', E.count);
    this.embersShown = (this.embersShown || 0) + 1;
  }

  applySaved() { for (const id of Object.keys(this.flags())) if (this.flags()[id]) this.open(id); }

  update(dt) {
    this.riding?.(dt);
    this.embers(dt);
    const a = this.anim;
    if (!a) return;
    a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    const vfx = this.game.battle.vfx;
    const g = a.gate;
    if (g.id === 'brambles') {
      // Fire runs through the thicket, which chars and shrinks into the ground.
      const m = this.brambles.mesh;
      m.scale.set(1 - k * 0.3, Math.max(0.01, 1 - k), 1 - k * 0.3);
      if (Math.random() < dt * 30) vfx.burst(g.at.clone().add(V((Math.random() - 0.5) * 10, 0.8 + Math.random() * 1.5 * (1 - k), (Math.random() - 0.5) * 3)), 'fire', 6);
    } else if (g.id === 'boulders') {
      // A beat of shaking, then the rocks crack and sink.
      const shake = k < 0.3 ? Math.sin(a.t * 60) * 0.06 : 0;
      for (const p of this.boulders) { this.sink(p, Math.max(0, (k - 0.3) / 0.7)); for (const s of p.slots || []) { s.geo.attributes.inst.setX(s.index, p.x + shake); } }
      if (k > 0.3 && Math.random() < dt * 25) vfx.burst(g.at.clone().add(V((Math.random() - 0.5) * 8, 0.5, (Math.random() - 0.5) * 3)), 'earth', 8);
    } else if (g.id === 'gustbridge') {
      this.bridge.visible = true;
      this.bridgeLevel.value = k;
    }
    if (k >= 1) {
      if (g.id === 'boulders') for (const p of this.boulders) for (const s of p.slots || []) s.geo.attributes.inst.setX(s.index, p.x);
      this.open(g.id);
      this.game.save();
      this.anim = null;
      a.resolve(true);
    }
  }

  // --- the wind bridge -------------------------------------------------------------------------

  /** The two lips of the chasm on the gate's road, found by walking out from its centre line. */
  buildWindBridge(scene, field) {
    const ch = field.cfg.chasm;
    const x = ch.centre[0];
    const lip = (side) => {
      let z = ch.centre[1];
      for (let k = 0; k < 60 && !(Math.abs(field.heightAt(x, z + side) - field.heightAt(x, z)) < 0.4 && field.heightAt(x, z) > field.heightAt(x, ch.centre[1]) + 10); k += 1) z += side;
      z += side * cfg.bridge.inset;
      return V(x, field.heightAt(x, z), z);
    };
    this.ends = [lip(1), lip(-1)];
    const [a, b] = this.ends;
    const len = a.distanceTo(b);
    const geo = new THREE.PlaneGeometry(cfg.bridge.width, len, 1, 24);
    geo.rotateX(-Math.PI / 2);
    // Bend it into an arc between the two lips.
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const t = pos.getZ(i) / len + 0.5;
      pos.setY(i, Math.sin(t * Math.PI) * cfg.bridge.arc);
    }
    const mid = a.clone().lerp(b, 0.5);
    this.bridgeLevel = uniform(0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const u = uv();
    const streak = fract(u.y.mul(cfg.bridge.streaks).sub(time.mul(cfg.bridge.speed)).add(sin(u.x.mul(9)).mul(0.1)));
    const edge = smoothstep(0.0, 0.25, u.x).mul(smoothstep(1.0, 0.75, u.x));
    const reach = smoothstep(this.bridgeLevel.sub(0.05), this.bridgeLevel, float(1).sub(u.y));
    mat.colorNode = mix(color(cfg.bridge.colors[0]), color(cfg.bridge.colors[1]), streak).mul(cfg.bridge.glow);
    mat.opacityNode = edge.mul(float(0.35).add(streak.mul(0.5))).mul(float(1).sub(reach));
    this.bridge = new THREE.Mesh(geo, mat);
    this.bridge.position.copy(mid);
    this.bridge.lookAt(b.x, mid.y, b.z);
    const tilt = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
    this.bridge.rotateX(-tilt);
    this.bridge.visible = false;
    this.bridge.name = 'wind-bridge';
    scene.add(this.bridge);
  }

  /** The chasm lip the apprentice is standing at, or null. */
  bridgeEnd(pos) {
    const i = this.ends.findIndex((e) => Math.hypot(pos.x - e.x, pos.z - e.z) < cfg.radius);
    return i < 0 ? null : { from: this.ends[i], to: this.ends[1 - i] };
  }

  /** Carries the apprentice (and the companion) across on the wind. */
  ride(end) {
    const game = this.game;
    const player = game.player;
    game.sfx.play('whoosh');
    return new Promise((resolve) => {
      const dur = cfg.bridge.rideSeconds;
      const from = end.from.clone();
      const to = end.to.clone();
      let t = 0;
      player.frozen = true;
      const facing = Math.atan2(to.x - from.x, to.z - from.z);
      const step = (dt) => {
        t = Math.min(1, t + dt / dur);
        const p = from.clone().lerp(to, t);
        p.y += Math.sin(t * Math.PI) * (cfg.bridge.arc + 1.5);
        player.placeAt(p, facing);
        if (Math.random() < 0.5) game.battle.vfx.burst(p.clone().add(V(0, 0.4, 0)), 'wind', 3);
        if (t >= 1) { player.frozen = false; this.riding = null; resolve(true); }
      };
      this.riding = step;
    });
  }
}

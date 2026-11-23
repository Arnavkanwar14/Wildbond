// The real-time command fight TRIAL, as pure logic: no three.js, no DOM, no clock of its own.
// step(dt, input) advances it and returns the events of that step, so the game stages them and
// scripts/sim-live.mjs plays thousands of fights in Node. Tuning: data/live.json plus one data file
// per module (live-foes, live-moves, live-controls, live-camera).
//
// The rules in one breath: you command your creature with moves on cooldowns; it runs to the
// move's range and fires. The foe throws attacks as ZONES on the ground (src/battle/live/zones.js);
// a zone may follow its target, then locks; at its impact whatever is inside is hit. After the lock
// two answers: step (your creature dashes the way you walk, out of the zone) or press Space as it
// closes (the parry). Do neither and the creature holds still and is hit.
//
// This file is the CORE: clock, HP, damage, zones, presses, the hold/step rule, events. The parts
// that make a fight interesting live in src/battle/live/ and are swapped by data:
//   foes.js     foe brains (by temperament)      will.js      your creature's own will
//   moves.js    how each move style plays         controls.js  the apprentice's roll / seal / recall
//   framing.js  the camera (used by liveMode)     zones.js     zone geometry
import { rollDamage } from './formulas.js';
import { dist, toward } from './live/util.js';
import { contains, advance } from './live/zones.js';
import { makeBrain } from './live/foes.js';
import { makeMoves } from './live/moves.js';
import { makeWill } from './live/will.js';
import { makeControls } from './live/controls.js';

export class LiveFight {
  /**
   * @param {object} o
   * @param {import('../game/monster.js').Roster} o.roster
   * @param {object} o.rules data/battle.json (damage, crit, stab)
   * @param {object} o.live data/live.json
   * @param {object} [o.foes] data/live-foes.json  @param {object} [o.moves] data/live-moves.json  @param {object} [o.controls] data/live-controls.json
   * @param {object} o.ally a monster (roster.create) - a stand-in, never the party's own
   * @param {object} o.foe a monster
   * @param {string} [o.temperament] the foe's temperament (spawns.json), picks its brain
   * @param {{x:number,z:number}} o.allyAt @param {{x:number,z:number}} o.foeAt @param {{x:number,z:number}} [o.apprenticeAt]
   */
  constructor({ roster, rules, live, foes = {}, moves = {}, controls = {}, ally, foe, temperament = null, allyAt, foeAt, apprenticeAt = null, rng = Math.random, radii = {} }) {
    this.roster = roster;
    this.rules = rules;
    this.L = live;
    this.cfg = { live, foes, moves, controls };
    this.rng = rng;
    this.time = 0;
    this.over = null;
    this.centre = { x: (allyAt.x + foeAt.x) / 2, z: (allyAt.z + foeAt.z) / 2 };
    const side = (m, at, kit, scale) => {
      const hp = Math.round(roster.stats(m).hp * scale);
      return { m, name: roster.species(m.speciesId).name, type: roster.species(m.speciesId).type, at: { ...at }, hp, maxHp: hp, kit, cool: kit.map(() => 0), buffs: [], act: null };
    };
    this.ally = side(ally, allyAt, live.kits[ally.speciesId] ?? ally.moves, live.hpScale.ally);
    // Type matchups are softened by live.json typeNorm (k): the foe's HP is x m^k, where m is how your
    // creature's own type hits the foe's, and each foe hit on your creature is x m^-k (hit()). Damage
    // then follows m^(1-k) both ways: 0 = the full type chart, 1 = every matchup plays alike.
    this.typeK = live.typeNorm ?? 0;
    const kHp = this.roster.typeMultiplier(roster.species(ally.speciesId).type, roster.species(foe.speciesId).type) ** this.typeK;
    this.foe = side(foe, foeAt, live.kits[foe.speciesId] ?? foe.moves, live.hpScale.foe * (live.hpScale.foeVs?.[ally.speciesId] ?? 1) * (live.hpScale.species?.[foe.speciesId] ?? 1) * kHp);
    // Per foe species (live.json foeAi.damageSpecies): its hits on your creature, on top of the brain's damage.
    this.foeDamage = live.foeAi.damageSpecies?.[foe.speciesId] ?? 1;
    this.foe.temperament = temperament;
    this.queued = null;
    this.foe.ai = { state: 'rest', until: live.foeAi.openRest, back: 0 };
    // Body radii (m): ranges in live.json are centre to centre for two bodyRadius creatures, so a
    // bigger body reaches (and is reached) from further out, and bodies never overlap.
    this.ally.rad = radii.ally ?? live.bodyRadius;
    this.foe.rad = radii.foe ?? live.bodyRadius;
    // The apprentice: where he stands, knocked down until, invulnerable (rolling) until.
    this.app = { at: apprenticeAt ? { ...apprenticeAt } : { ...allyAt }, downUntil: 0, iUntil: 0 };
    this.zones = [];      // live telegraphs, both sides
    this.windows = [];    // press windows that are not zones (Resonance on your own hit: moves.js)
    this.bond = 0;        // the Bond gauge (moves.js fills and spends it)
    this.bondMax = 1;
    this.nextId = 1;
    this.events = [];
    this.brain = makeBrain(this);
    this.moves = makeMoves(this);
    this.will = makeWill(this);
    this.controls = makeControls(this);
  }

  emit(e) { this.events.push({ t: +this.time.toFixed(3), ...e }); }

  move(id) { return { id, ...this.roster.move(id) }; }

  /** The style name of a move: its moves.json `anim`, 'lunge' if none, 'support' with no power. */
  styleName(mv) { return mv.power ? (mv.anim ?? 'lunge') : 'support'; }

  style(mv) { return this.L.styles[this.styleName(mv)]; }

  /** A style's range between these two bodies' centres. */
  reach(st) { return st.range + this.ally.rad + this.foe.rad - 2 * this.L.bodyRadius; }

  /** Pushes the creature out of the foe's body (the foe is the heavier one). A fighter with
   * `ghost` set (a lunge passing through, a charge) is left alone that step. */
  separate() {
    if (this.ally.ghost || this.foe.ghost) return;
    const a = this.ally.at, f = this.foe.at, min = this.ally.rad + this.foe.rad, d = dist(a, f);
    if (d >= min) return;
    const ux = d > 1e-4 ? (a.x - f.x) / d : 1, uz = d > 1e-4 ? (a.z - f.z) / d : 0;
    a.x = f.x + ux * min; a.z = f.z + uz * min;
  }

  cooldown(mv) { return this.style(mv).cooldown + (mv.power || 0) * this.L.cooldownPerPower; }

  /** The most urgent unresolved foe zone aimed at your creature (what the player must answer), or null. */
  threat() {
    let best = null;
    for (const z of this.zones) if (z.owner === 'foe' && !z.done && z.targets.includes('ally') && (!best || z.impact < best.impact)) best = z;
    return best;
  }

  /** What the HUD shows: each move with its cooldown share, every zone, the Bond gauge. */
  view() {
    const a = this.ally;
    const t = this.threat();
    // land: s until one of your zones is expected to land (a dash's or a bolt's moment follows its
    // contact; `left` is only their timeout), null without a Resonance window. aimAt: a foe zone's aim
    // point (fans, bolts), for the aim lane.
    const zv = (z) => ({ id: z.id, owner: z.owner, type: z.move?.type ?? null, shape: z.shape, x: z.x, z: z.z, r: z.r, dir: z.dir, angle: z.angle, length: z.length, width: z.width, locked: !!z.locked, left: z.impact - this.time, of: z.impact - z.start, land: z.window && !z.window.done ? z.window.at - this.time : null, parryable: !!z.parryable, targets: z.targets, surge: !!z.surge, aimAt: z.aimAt });
    // The open Resonance window of your creature's move: `left` s to its landing (negative = it just
    // landed and a press still adds a bonus), closes in `until` s; zone null = not thrown yet.
    const res = this.windows.filter((w) => w.resonance && !w.done).sort((p, q) => p.at - q.at)[0];
    const at = (p) => ({ x: p.x, z: p.z });
    return {
      ally: { name: a.name, hp: a.hp, maxHp: a.maxHp }, foe: { name: this.foe.name, hp: this.foe.hp, maxHp: this.foe.maxHp },
      pos: { ally: at(a.at), foe: at(this.foe.at), apprentice: at(this.app.at), allyRad: a.rad, foeRad: this.foe.rad },
      land: res ? { left: res.at - this.time, until: res.until - this.time, zone: res.zone } : null,
      moves: a.kit.map((id, i) => { const mv = this.move(id); return { id, name: mv.name, type: mv.type, cool: a.cool[i], of: this.cooldown(mv), queued: this.queued === i, acting: a.act?.slot === i }; }),
      ring: t ? { x: t.x, z: t.z, r: t.r, locked: !!t.locked, left: t.impact - this.time, of: t.impact - t.start } : null,
      zones: this.zones.filter((z) => !z.done).map(zv),
      bond: this.bond, bondMax: this.bondMax,
      app: { down: this.app.downUntil > this.time, invulnerable: this.app.iUntil > this.time },
      controls: this.controls.view?.() ?? null,
    };
  }

  statMult(s, stat) {
    return s.buffs.filter((b) => b.stat === stat && b.until > this.time).reduce((k, b) => k * this.L.buff.step ** b.by, 1);
  }

  /** One hit from `from` on `to` with move `mv` (power may be overridden for the counter). */
  hit(from, to, mv, take = 1, power = mv.power) {
    const a = this.roster.stats(from.m);
    const d = this.roster.stats(to.m);
    const multiplier = this.roster.typeMultiplier(mv.type, to.type);
    const crit = this.rng() < this.rules.crit.chance;
    let amount = rollDamage({ level: from.m.level, power, atk: a.atk * this.statMult(from, 'atk'), def: d.def * this.statMult(to, 'def'), multiplier, crit }, this.rules, this.rng);
    if (mv.type === from.type) amount *= this.rules.stab;
    if (from === this.foe && to === this.ally) amount *= this.foeDamage * (this.typeK ? multiplier ** -this.typeK : 1); // typeNorm, damageSpecies (constructor)
    amount = Math.max(take > 0 ? 1 : 0, Math.round(amount * take));
    to.hp = Math.max(0, to.hp - amount);
    return { amount, multiplier, crit };
  }

  /**
   * Throws a zone. spec:
   *   owner 'foe' | 'ally'; shape + geometry (zones.js); targets: any of 'ally', 'foe', 'apprentice'
   *   impact: fight time it lands; lockAt: when it stops following (default impact - foeAi.lockBefore)
   *   track: 'ally' | 'foe' | 'apprentice' | null - the zone's anchor follows that body until the lock
   *   parryable: Space as it closes grades a parry (foe zones on your creature)
   *   move: the move (type, power, hits); scale: damage multiplier; pad: grows the shape at the test
   *   onResolve({ inside, grade, apprentice }): called after it lands unless the fight ended
   *   onStep(zone, dt): optional, every step until it lands (move a bolt's aim, grow a cone...)
   * Bolts (shape 'bolt') move by vx/vz every step; with `hitOnContact` they land the moment they
   * touch a target (or at impact, whichever is first).
   */
  telegraph(spec) {
    const z = { id: this.nextId++, start: this.time, lockAt: spec.impact - this.L.foeAi.lockBefore, track: null, parryable: false, pad: 0, scale: 1, pressed: null, locked: false, done: false, ...spec };
    this.zones.push(z);
    if (z.owner === 'foe') this.will.onZone(z);
    return z;
  }

  /** Opens a press window that is not a zone: { at, onPress(offset) } (offset = press - at, s). */
  window(spec) { const w = { done: false, ...spec }; this.windows.push(w); return w; }

  /**
   * @param {number} dt seconds
   * @param {object} input
   * @param {{x:number,z:number}} input.apprentice where the apprentice stands
   * @param {number|null} [input.command] a kit slot (0-3) pressed this step
   * @param {number|null} [input.parryAt] fight time of a Space press this step
   * roll / seal / recall / surge: see controls.js and moves.js
   */
  step(dt, input) {
    this.events = [];
    if (this.over) return this.events;
    this.time += dt;
    const a = this.ally;
    for (let i = 0; i < a.cool.length; i += 1) a.cool[i] = Math.max(0, a.cool[i] - dt);
    this.app.at = { x: input.apprentice.x, z: input.apprentice.z };
    if (input.command !== null && input.command !== undefined) this.order(input.command);
    if (input.parryAt !== null && input.parryAt !== undefined) this.press(input.parryAt);
    this.controls.step(input, dt);
    if (this.over) return this.events; // a Seal Card caught it
    this.moves.input(input, dt);
    this.stepAlly(dt, input.apprentice);
    if (!this.over) {
      this.brain.step(dt);
      this.stepZones(dt);
    }
    this.separate();
    // Walking away: past the leash from where the fight began AND clear of the foe (live.json fleeFromFoe), so a
    // player who drifts along with a kiting foe is still in the fight.
    if (dist(input.apprentice, this.centre) > this.L.leash && dist(input.apprentice, this.foe.at) > this.L.fleeFromFoe) this.end('fled');
    return this.events;
  }

  order(slot) {
    const a = this.ally;
    if (slot < 0 || slot >= a.kit.length) return;
    const mv = this.move(a.kit[slot]);
    if (a.cool[slot] > 0) { this.emit({ type: 'cooling', slot, name: mv.name }); return; }
    if (a.act) { if (this.L.ally.queue) this.queued = slot; return; }
    if (this.app.downUntil > this.time) return; // knocked down: he cannot call
    this.queued = null;
    a.act = { slot, mv, phase: 'approach', until: 0 };
    this.emit({ type: 'command', slot, id: mv.id, name: mv.name });
  }

  /** Drops the creature's current move (a knockdown, a recall, a step out of a zone). */
  cancel(reason) {
    const a = this.ally;
    if (a.act) this.emit({ type: 'break-off', side: 'ally', id: a.act.mv.id, reason });
    a.act = null;
    this.queued = null;
  }

  stepAlly(dt, apprentice) {
    const a = this.ally;
    const f = this.foe;
    const A = this.L.ally;
    // Once a foe zone on your creature locks, the creature does what you do: walk and it breaks off
    // whatever it was doing and dashes the way you walk; stand still and it holds (or its own will
    // moves it: will.js). Only a step that STARTS after the lock counts: someone who never stops
    // walking would otherwise dodge every zone for free.
    const locked = this.zones.some((z) => z.owner === 'foe' && z.locked && !z.done && z.targets.includes('ally'));
    const prev = this.prevApprentice ?? apprentice;
    const moved = dist(apprentice, prev);
    this.prevApprentice = { x: apprentice.x, z: apprentice.z };
    const walking = moved / dt >= A.walkFrom && this.app.downUntil <= this.time;
    // A leap already started finishes whatever the keys do: a real key reaches the fight ~0.1 s
    // late (frame + acceleration), so a dash that only lasted while he walked fell short in game.
    if (this.leap) {
      const s = Math.min(this.leap.left, A.leapSpeed * dt);
      a.at = { x: a.at.x + this.leap.dir.x * s, z: a.at.z + this.leap.dir.z * s };
      this.leap.left -= s;
      if (this.leap.left <= 1e-6) this.leap = null;
      return;
    }
    if (!locked) this.dodge = { armed: !walking, used: false };
    if (locked) {
      let dir = null;
      if (!this.dodge.used && walking && this.dodge.armed) dir = { x: (apprentice.x - prev.x) / moved, z: (apprentice.z - prev.z) / moved };
      else if (!walking) { this.dodge.armed = true; if (!this.dodge.used) dir = this.will.onHold(dt); }
      if (!dir) return;
      // One leap per locked zone: leapDistance m the way he stepped (or the way its will chose).
      this.dodge.used = true;
      if (a.act) this.cancel('step');
      this.leap = { dir, left: A.leapDistance };
      this.emit({ type: 'leap', side: 'ally' });
      return;
    }
    if (!a.act && this.queued !== null) { const q = this.queued; this.queued = null; this.order(q); }
    const act = a.act;
    if (!act) {
      // Heel: beside the apprentice, turned heelAngle off the line to the foe (straight ahead of him
      // it stood behind his body on the camera's line).
      const len = dist(apprentice, f.at) || 1;
      const ux = (f.at.x - apprentice.x) / len, uz = (f.at.z - apprentice.z) / len;
      const th = (A.heelAngle * Math.PI) / 180;
      const heel = { x: apprentice.x + (ux * Math.cos(th) - uz * Math.sin(th)) * A.heel, z: apprentice.z + (ux * Math.sin(th) + uz * Math.cos(th)) * A.heel };
      a.at = toward(a.at, heel, A.heelSpeed * dt);
      return;
    }
    this.moves.step(act, dt);
  }

  /** Tracks, locks, moves and resolves every live zone, in the order they were thrown. */
  stepZones(dt) {
    const P = this.L.parry;
    const late = Math.max(P.perfect[1], P.resonant[1]);
    const body = { ally: this.ally, foe: this.foe };
    for (const z of this.zones) {
      if (z.done) continue;
      // Follows its target until the lock, then stays put (a creature that merely wanders is caught).
      if (!z.locked) {
        if (this.time >= z.lockAt) { z.locked = true; this.emit({ type: 'lock', side: z.owner, id: z.id, shape: z.shape, ring: { x: z.x, z: z.z, r: z.r } }); }
        else if (z.track) { const at = z.track === 'apprentice' ? this.app.at : body[z.track].at; z.x = at.x; z.z = at.z; }
      }
      advance(z, dt);
      z.onStep?.(z, dt);
      const touching = z.hitOnContact && z.targets.some((t) => this.inside(z, t));
      // A parryable zone resolves once the late side of the parry windows has passed, so a press
      // just after it closes still counts; it is drawn landing at the impact itself.
      if (touching || this.time >= z.impact + (z.parryable ? late : 0)) this.resolve(z);
      if (this.over) return;
    }
    this.zones = this.zones.filter((z) => !z.done);
    this.windows = this.windows.filter((w) => !w.done && (w.until === undefined || w.until > this.time));
  }

  inside(z, target) {
    if (target === 'apprentice') return contains(z, this.app.at, z.pad);
    const s = target === 'ally' ? this.ally : this.foe;
    return contains(z, s.at, z.pad === 'body' ? s.rad : z.pad);
  }

  resolve(z) {
    z.done = true;
    const P = this.L.parry;
    const src = z.owner === 'foe' ? this.foe : this.ally;
    const off = z.pressed === null ? null : z.pressed - z.impact;
    const grade = off === null ? null : off >= P.perfect[0] && off <= P.perfect[1] ? 'perfect' : off >= P.resonant[0] && off <= P.resonant[1] ? 'resonant' : 'early';
    let inside = false;
    for (const t of z.targets) {
      if (t === 'apprentice') continue;
      const to = t === 'ally' ? this.ally : this.foe;
      if (!this.inside(z, t)) { this.emit({ type: 'dodged', side: z.owner, id: z.move?.id, zone: z.id }); continue; }
      inside = true;
      const take = (z.parryable && t === 'ally' ? P.take[grade] ?? 1 : 1) * z.scale;
      for (let h = 0; h < (z.move?.hits || 1) && to.hp > 0; h += 1) {
        const r = this.hit(src, to, z.move, take);
        this.emit({ type: 'hit', side: z.owner, id: z.move?.id, zone: z.id, grade: t === 'ally' ? grade : null, ...r, hp: to.hp, maxHp: to.maxHp });
      }
      if (t === 'ally' && z.parryable && grade === 'perfect') {
        const r = this.hit(this.ally, this.foe, { type: 'neutral' }, 1, P.counterPower);
        this.emit({ type: 'counter', side: 'ally', ...r, hp: this.foe.hp, maxHp: this.foe.maxHp });
      }
    }
    let apprentice = false;
    if (z.targets.includes('apprentice') && this.inside(z, 'apprentice')) {
      apprentice = this.app.iUntil <= this.time;
      if (apprentice) {
        this.app.downUntil = this.time + (this.cfg.controls.knockdown?.seconds ?? 0);
        this.cancel('knockdown');
        this.emit({ type: 'knockdown', side: z.owner, zone: z.id, seconds: this.cfg.controls.knockdown?.seconds ?? 0 });
      } else this.emit({ type: 'evaded', side: z.owner, zone: z.id });
    }
    if (this.ally.hp <= 0) { this.end('lose'); return; }
    if (this.foe.hp <= 0) { this.end('win'); return; }
    z.onResolve?.({ inside, grade, apprentice });
  }

  /** A Space press at fight time `at`: given to the nearest open press - a parryable zone or a window. */
  press(at) {
    const E = this.L.parry.earliest;
    let best = null, bestOff = Infinity;
    for (const z of this.zones) {
      if (z.done || !z.parryable || z.pressed !== null || at - z.impact < E) continue;
      const off = Math.abs(at - z.impact);
      if (off < bestOff) { best = { zone: z }; bestOff = off; }
    }
    // A press that would land a parry is the parry's, even when a landing of your own is nearer in
    // time: losing a defensive press to Resonance costs far more than missing a bonus.
    const R = this.L.parry.resonant;
    const parries = best && at - best.zone.impact >= R[0] && at - best.zone.impact <= R[1];
    for (const w of parries ? [] : this.windows) {
      // A window with `from` takes any press after that fight time (moves.js: the first press after a
      // windup starts is THE Resonance press); otherwise presses earlier than `earliest` are not its.
      if (w.done || (w.from !== undefined ? at < w.from : at - w.at < (w.earliest ?? E))) continue;
      const off = Math.abs(at - w.at);
      if (off < bestOff) { best = { window: w }; bestOff = off; }
    }
    if (!best) return; // far too early, or nothing to press for
    if (best.zone) {
      best.zone.pressed = at;
      this.emit({ type: 'parry-press', early: at - best.zone.impact < this.L.parry.resonant[0] });
    } else {
      best.window.done = true;
      best.window.onPress?.(at - best.window.at);
    }
  }

  end(result) {
    if (this.over) return;
    this.over = result;
    this.emit({ type: 'end', result });
  }
}

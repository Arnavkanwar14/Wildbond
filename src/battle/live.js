// The real-time command fight TRIAL, as pure logic: no three.js, no DOM, no clock of its own.
// step(dt, input) advances it and returns the events of that step, so the game stages them and
// scripts/sim-live.mjs plays thousands of fights in Node. All tuning is data/live.json.
//
// The rules in one breath: you command your creature with moves on cooldowns; it runs to the
// move's range and fires. The foe winds up with a ring on the ground where your creature stood;
// at impact anything inside the ring is hit. The ring follows your creature, then locks; after the
// lock two answers: walk (your creature dashes the way you walk, out of the ring) or press Space
// as the ring closes (the parry). Do neither and it holds still and is hit.
import { rollDamage } from './formulas.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toward = (p, target, d) => {
  const len = dist(p, target);
  if (len <= d || len < 1e-6) return { x: target.x, z: target.z };
  return { x: p.x + ((target.x - p.x) / len) * d, z: p.z + ((target.z - p.z) / len) * d };
};
const between = (lo, hi, rng) => lo + (hi - lo) * rng();

export class LiveFight {
  /**
   * @param {object} o
   * @param {import('../game/monster.js').Roster} o.roster
   * @param {object} o.rules data/battle.json (damage, crit, stab)
   * @param {object} o.live data/live.json
   * @param {object} o.ally a monster (roster.create) - a stand-in, never the party's own
   * @param {object} o.foe a monster
   * @param {{x:number,z:number}} o.allyAt @param {{x:number,z:number}} o.foeAt
   */
  constructor({ roster, rules, live, ally, foe, allyAt, foeAt, rng = Math.random, radii = {} }) {
    this.roster = roster;
    this.rules = rules;
    this.L = live;
    this.rng = rng;
    this.time = 0;
    this.over = null;
    this.centre = { x: (allyAt.x + foeAt.x) / 2, z: (allyAt.z + foeAt.z) / 2 };
    const side = (m, at, kit, scale) => {
      const hp = Math.round(roster.stats(m).hp * scale);
      return { m, name: roster.species(m.speciesId).name, type: roster.species(m.speciesId).type, at: { ...at }, hp, maxHp: hp, kit, cool: kit.map(() => 0), buffs: [], act: null };
    };
    this.ally = side(ally, allyAt, live.kits[ally.speciesId] ?? ally.moves, live.hpScale.ally);
    this.foe = side(foe, foeAt, live.kits[foe.speciesId] ?? foe.moves, live.hpScale.foe * (live.hpScale.foeVs?.[ally.speciesId] ?? 1));
    this.queued = null;
    this.foe.ai = { state: 'rest', until: live.foeAi.openRest, back: 0 };
    // Body radii (m): ranges in live.json are centre to centre for two bodyRadius creatures, so a
    // bigger body reaches (and is reached) from further out, and bodies never overlap.
    this.ally.rad = radii.ally ?? live.bodyRadius;
    this.foe.rad = radii.foe ?? live.bodyRadius;
    this.events = [];
  }

  emit(e) { this.events.push({ t: +this.time.toFixed(3), ...e }); }

  move(id) { return { id, ...this.roster.move(id) }; }

  style(mv) { return this.L.styles[mv.power ? (mv.anim ?? 'lunge') : 'support']; }

  /** A style's range between these two bodies' centres. */
  reach(st) { return st.range + this.ally.rad + this.foe.rad - 2 * this.L.bodyRadius; }

  /** Pushes the creature out of the foe's body (the foe is the heavier one). */
  separate() {
    const a = this.ally.at, f = this.foe.at, min = this.ally.rad + this.foe.rad, d = dist(a, f);
    if (d >= min) return;
    const ux = d > 1e-4 ? (a.x - f.x) / d : 1, uz = d > 1e-4 ? (a.z - f.z) / d : 0;
    a.x = f.x + ux * min; a.z = f.z + uz * min;
  }

  cooldown(mv) { return this.style(mv).cooldown + (mv.power || 0) * this.L.cooldownPerPower; }

  /** What the HUD shows: each move with its cooldown share. */
  view() {
    const a = this.ally;
    return {
      ally: { name: a.name, hp: a.hp, maxHp: a.maxHp }, foe: { name: this.foe.name, hp: this.foe.hp, maxHp: this.foe.maxHp },
      moves: a.kit.map((id, i) => { const mv = this.move(id); return { id, name: mv.name, type: mv.type, cool: a.cool[i], of: this.cooldown(mv), queued: this.queued === i, acting: a.act?.slot === i }; }),
      ring: this.foe.ai.state === 'windup' ? { ...this.foe.ai.ring, locked: !!this.foe.ai.locked, left: this.foe.ai.impact - this.time, of: this.foe.ai.impact - this.foe.ai.start } : null,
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
    amount = Math.max(take > 0 ? 1 : 0, Math.round(amount * take));
    to.hp = Math.max(0, to.hp - amount);
    return { amount, multiplier, crit };
  }

  /**
   * @param {number} dt seconds
   * @param {object} input
   * @param {{x:number,z:number}} input.apprentice where the apprentice stands
   * @param {number|null} [input.command] a kit slot (0-3) pressed this step
   * @param {number|null} [input.parryAt] fight time of a Space press this step
   */
  step(dt, input) {
    this.events = [];
    if (this.over) return this.events;
    this.time += dt;
    const a = this.ally;
    const f = this.foe;
    for (let i = 0; i < a.cool.length; i += 1) a.cool[i] = Math.max(0, a.cool[i] - dt);
    if (input.command !== null && input.command !== undefined) this.order(input.command);
    if (input.parryAt !== null && input.parryAt !== undefined) this.press(input.parryAt);
    this.stepAlly(dt, input.apprentice);
    this.stepFoe(dt);
    this.separate();
    if (dist(input.apprentice, this.centre) > this.L.leash) this.end('fled');
    return this.events;
  }

  order(slot) {
    const a = this.ally;
    if (slot < 0 || slot >= a.kit.length) return;
    const mv = this.move(a.kit[slot]);
    if (a.cool[slot] > 0) { this.emit({ type: 'cooling', slot, name: mv.name }); return; }
    if (a.act) { if (this.L.ally.queue) this.queued = slot; return; }
    this.queued = null;
    a.act = { slot, mv, phase: 'approach', until: 0 };
    this.emit({ type: 'command', slot, id: mv.id, name: mv.name });
  }

  stepAlly(dt, apprentice) {
    const a = this.ally;
    const f = this.foe;
    const A = this.L.ally;
    // Once a foe ring locks, the creature does what you do: walk and it breaks off whatever it was
    // doing and dashes the way you walk; stand still and it holds. (Left to itself it used to run
    // out of a locked ring on its own - returning to heel after a move - or be stuck in one while
    // running in, so the player's answer decided little.)
    const locked = f.ai.state === 'windup' && f.ai.locked;
    const prev = this.prevApprentice ?? apprentice;
    const moved = dist(apprentice, prev);
    this.prevApprentice = { x: apprentice.x, z: apprentice.z };
    const walking = moved / dt >= A.walkFrom;
    // Only a step that STARTS after the lock counts: someone who never stops walking would
    // otherwise dodge every ring for free. Walking through the lock, he has to stop and step again.
    if (!locked) this.dodge = { armed: !walking, on: false };
    if (locked) {
      if (!walking) { this.dodge.armed = true; this.dodge.on = false; return; }
      if (!this.dodge.on && !this.dodge.armed) return;
      this.dodge.on = true;
      if (a.act) { this.emit({ type: 'break-off', side: 'ally', id: a.act.mv.id }); a.act = null; this.queued = null; }
      a.at = { x: a.at.x + ((apprentice.x - prev.x) / moved) * A.breakSpeed * dt, z: a.at.z + ((apprentice.z - prev.z) / moved) * A.breakSpeed * dt };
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
    const st = this.style(act.mv);
    if (act.phase === 'approach') {
      if (dist(a.at, f.at) > this.reach(st)) { a.at = toward(a.at, f.at, A.runSpeed * dt); return; }
      act.phase = 'windup';
      act.until = this.time + st.windup;
      this.emit({ type: 'windup', side: 'ally', id: act.mv.id, anim: act.mv.anim ?? null, impactIn: st.windup });
    }
    if (act.phase === 'windup' && this.time >= act.until) {
      a.cool[act.slot] = this.cooldown(act.mv);
      if (!act.mv.power) {
        const e = act.mv.effect ?? {};
        if (e.stat) a.buffs.push({ stat: e.stat, by: e.by, until: this.time + this.L.buff.seconds });
        this.emit({ type: 'support', side: 'ally', id: act.mv.id, stat: e.stat ?? null });
      } else if (dist(a.at, f.at) <= this.reach(st) + A.reachSlack) {
        for (let h = 0; h < (act.mv.hits || 1) && f.hp > 0; h += 1) {
          const r = this.hit(a, f, act.mv);
          this.emit({ type: 'hit', side: 'ally', id: act.mv.id, ...r, hp: f.hp, maxHp: f.maxHp });
        }
      } else this.emit({ type: 'miss', side: 'ally', id: act.mv.id });
      act.phase = 'recover';
      act.until = this.time + A.recover;
      if (f.hp <= 0) this.end('win');
    }
    if (act.phase === 'recover' && this.time >= act.until) a.act = null;
  }

  stepFoe(dt) {
    const a = this.ally;
    const f = this.foe;
    const F = this.L.foeAi;
    const ai = f.ai;
    if (this.over) return;
    if (ai.state === 'rest' || ai.state === 'stagger') {
      // After a contact strike it steps back out of the creature's face.
      if (ai.back > 0) { const d = dist(f.at, a.at) || 1; const s = Math.min(ai.back, F.speed * dt); f.at = { x: f.at.x + ((f.at.x - a.at.x) / d) * s, z: f.at.z + ((f.at.z - a.at.z) / d) * s }; ai.back -= s; }
      if (this.time >= ai.until) { ai.state = 'choose'; }
      else return;
    }
    if (ai.state === 'choose') {
      // Engine-like weighting: power x type x STAB, cooldowns respected.
      const ready = f.kit.map((id, i) => [id, i]).filter(([, i]) => f.cool[i] <= this.time);
      const pool = ready.length ? ready : f.kit.map((id, i) => [id, i]);
      const w = pool.map(([id]) => { const mv = this.move(id); return (mv.power || F.supportWeight) * this.roster.typeMultiplier(mv.type, a.type) * (mv.type === f.type ? this.rules.stab : 1); });
      let roll = this.rng() * w.reduce((s, x) => s + x, 0);
      let k = w.findIndex((x) => (roll -= x) <= 0);
      if (k < 0) k = pool.length - 1;
      const [id, slot] = pool[k];
      ai.mv = this.move(id);
      ai.slot = slot;
      ai.state = 'approach';
    }
    const st = this.style(ai.mv);
    if (ai.state === 'approach') {
      if (dist(f.at, a.at) > this.reach(st)) { f.at = toward(f.at, a.at, F.speed * dt); return; }
      ai.state = 'windup';
      ai.start = this.time;
      ai.impact = this.time + between(F.telegraph[0], F.telegraph[1], this.rng);
      ai.ring = { x: a.at.x, z: a.at.z, r: st.ring };
      ai.pressed = null;
      ai.locked = false;
      this.emit({ type: 'windup', side: 'foe', id: ai.mv.id, name: ai.mv.name, anim: ai.mv.anim ?? null, ring: { ...ai.ring }, impactIn: ai.impact - this.time });
      return;
    }
    // The ring follows the creature until lockBefore s before the impact, then stays put: walking out
    // has to happen after the lock, and a creature that merely wanders is still caught.
    if (ai.state === 'windup' && !ai.locked) {
      if (this.time >= ai.impact - F.lockBefore) { ai.locked = true; this.emit({ type: 'lock', side: 'foe', ring: { ...ai.ring } }); }
      else { ai.ring.x = a.at.x; ai.ring.z = a.at.z; }
    }
    // Resolved once the late side of the parry windows has passed, so a press just after the ring
    // closes still counts; the ring and the strike are drawn at the impact itself.
    if (ai.state === 'windup' && this.time >= ai.impact + Math.max(this.L.parry.perfect[1], this.L.parry.resonant[1])) {
      f.cool[ai.slot] = this.time + this.cooldown(ai.mv);
      const P = this.L.parry;
      const off = ai.pressed === null ? null : ai.pressed - ai.impact;
      const grade = off === null ? null : off >= P.perfect[0] && off <= P.perfect[1] ? 'perfect' : off >= P.resonant[0] && off <= P.resonant[1] ? 'resonant' : 'early';
      const inside = dist(a.at, ai.ring) <= ai.ring.r;
      if (!inside) this.emit({ type: 'dodged', side: 'foe', id: ai.mv.id });
      else {
        const take = P.take[grade] ?? 1;
        for (let h = 0; h < (ai.mv.hits || 1) && a.hp > 0; h += 1) {
          const r = this.hit(f, a, ai.mv, take * (this.L.foeAi.damageVs?.[a.m.speciesId] ?? this.L.foeAi.damage));
          this.emit({ type: 'hit', side: 'foe', id: ai.mv.id, grade, ...r, hp: a.hp, maxHp: a.maxHp });
        }
        if (grade === 'perfect') {
          const r = this.hit(a, f, { type: 'neutral' }, 1, P.counterPower);
          this.emit({ type: 'counter', side: 'ally', ...r, hp: f.hp, maxHp: f.maxHp });
        }
      }
      if (a.hp <= 0) { this.end('lose'); return; }
      if (f.hp <= 0) { this.end('win'); return; }
      ai.back = this.style(ai.mv).range < F.contactBelow ? F.stepBack : 0;
      ai.state = grade === 'perfect' && inside ? 'stagger' : 'rest';
      ai.until = this.time + F.recover + (ai.state === 'stagger' ? F.stagger : between(F.rest[0], F.rest[1], this.rng));
      if (ai.state === 'stagger') this.emit({ type: 'stagger', side: 'foe', seconds: F.stagger });
    }
  }

  /** A Space press at fight time `at`: graded against the foe's ring when it lands. */
  press(at) {
    const ai = this.foe.ai;
    if (ai.state !== 'windup' || ai.pressed !== null) return;
    if (at - ai.impact < this.L.parry.earliest) return; // far too early: not a parry attempt at all
    ai.pressed = at;
    this.emit({ type: 'parry-press', early: at - ai.impact < this.L.parry.resonant[0] });
  }

  end(result) {
    if (this.over) return;
    this.over = result;
    this.emit({ type: 'end', result });
  }
}

// Resonance battle rules, independent of rendering, input and the clock.
//
// A battle advances through generators. Each one yields events for the presentation to play, and
// requests it must answer: a `timing` request is answered with the grade of the player's press on
// a closing ring (the 3D battle) or a scripted grade (scripts/test-battle.mjs); a
// `choose-replacement` request is answered with a party index, `choose-evolution` with a species id,
// `choose-forget` with the index of the move to forget (or -1 to skip the new one). Keeping every rule here, with no
// three.js and no clock, is what lets the tests prove that timing changes outcomes.
//
//   const events = battle.start();            // then, each turn:
//   const events = battle.turn({ kind: 'move', moveId: 'gust' });
//   let step = events.next();
//   while (!step.done) step = events.next(answer(step.value));
import {
  strikeMultiplier, braceReduction, sealMultiplier, rollDamage, catchChance, fleeChance,
} from './formulas.js';

export class Battle {
  /**
   * @param {object} o
   * @param {import('../game/monster.js').Roster} o.roster
   * @param {object} o.rules data/battle.json
   * @param {object[]} o.party the player's creatures (mutated: HP, XP, Bond, status)
   * @param {object[]} o.foes the opposing creatures, in send-out order
   * @param {() => number} o.rng random source in [0, 1)
   * @param {boolean} [o.wild] wild creatures can be sealed
   * @param {boolean} [o.canFlee]
   * @param {number} [o.cards] Seal Cards in hand
   * @param {('ambush'|'charged'|null)} [o.opening] who struck first in the world
   * @param {object[]} [o.phases] a guardian's phases, highest `at` first: when the first foe's HP
   *   share falls to `at`, its stats are multiplied by `boost`, its moves become `moves`, and a
   *   `phase` event fires
   */
  constructor({ roster, rules, party, foes, rng, wild = true, canFlee = true, cards = 0, opening = null, context = {}, phases = [] }) {
    this.phases = phases.map((p, index) => ({ ...p, index }));
    // Where and when the fight happens: evolution branches count wins by period, weather and zone.
    this.context = { period: 'day', weather: 'clear', zone: null, ...context };
    this.roster = roster;
    this.rules = rules;
    this.party = party;
    this.foes = foes;
    this.rng = rng;
    this.wild = wild;
    this.canFlee = canFlee;
    this.cards = cards;
    this.opening = opening;
    this.allyIndex = Math.max(0, party.findIndex((m) => m.hp > 0));
    this.foeIndex = 0;
    this.turns = 0;
    this.over = false;
    this.result = null;
    this.intent = null;
    this.fleeAttempts = 0;
    this.participants = new Set([this.allyIndex]);
    this.skipFoeTurn = opening === 'ambush';
    this.caught = null;
    // Battle-only state per creature (never saved): Focus, atk/def stages, the Break bar.
    this.states = new WeakMap();
  }

  /** A creature's battle state, made on first use. */
  st(m) {
    let s = this.states.get(m);
    if (!s) { s = { focus: this.rules.focus.start, atk: 0, def: 0, brk: 0, broken: false }; this.states.set(m, s); }
    return s;
  }

  /** A move by id; 'strike' is the basic Strike, in the creature's own type. */
  moveOf(id, m) {
    if (id !== 'strike') return { hits: 1, ring: 'normal', cost: 0, gain: 0, ...this.roster.move(id) };
    const b = this.rules.basic;
    return { id, name: b.name, type: this.typeOf(m), power: b.power, accuracy: 100, priority: 0, cost: 0, gain: b.gain, hits: 1, ring: 'normal', desc: b.desc };
  }

  /** The multiplier of n raise (n > 0) or lower (n < 0) steps. */
  stageMult(n) { const k = 1 + this.rules.stage.step * Math.abs(n); return n >= 0 ? k : 1 / k; }

  get ally() { return this.party[this.allyIndex]; }
  get foe() { return this.foes[this.foeIndex]; }

  other(side) { return side === 'ally' ? 'foe' : 'ally'; }
  of(side) { return side === 'ally' ? this.ally : this.foe; }
  typeOf(monster) { return this.roster.species(monster.speciesId).type; }

  /** A copy of one side for the UI. */
  view(side) {
    const m = this.of(side);
    return this.summary(m, side);
  }

  summary(m, side = null) {
    const s = this.roster.species(m.speciesId);
    return {
      side, uid: m.uid, speciesId: m.speciesId, name: m.nickname || s.name, type: s.type, level: m.level,
      hp: m.hp, maxHp: this.roster.stats(m).hp, bond: m.bond, bondMax: this.rules.bond.max, status: m.status,
      ...this.battleState(m),
    };
  }

  battleState(m) {
    const s = this.st(m);
    return { focus: s.focus, focusMax: this.rules.focus.max, breakBar: s.brk, breakMax: this.rules.breakBar.max, broken: s.broken, stages: { atk: s.atk, def: s.def } };
  }

  moveView(id, targetType, user = this.ally, surge = false) {
    const mv = this.moveOf(id, user);
    const cost = surge ? 0 : mv.cost;
    return {
      id, name: mv.name, type: mv.type, power: mv.power, accuracy: mv.accuracy, priority: mv.priority,
      effect: mv.effect || null, desc: mv.desc, multiplier: mv.power ? this.roster.typeMultiplier(mv.type, targetType) : 1,
      cost, gain: mv.gain, hits: mv.hits, ring: mv.ring, stab: mv.power > 0 && mv.type === this.typeOf(user),
      affordable: this.st(user).focus >= cost,
    };
  }

  speed(m) {
    return this.roster.stats(m).spd * (m.status === 'soak' ? this.rules.statuses.soak.speed : 1);
  }

  sealChance() {
    const foe = this.foe;
    return catchChance({
      maxHp: this.roster.stats(foe).hp, hp: foe.hp,
      catchRate: this.roster.species(foe.speciesId).catchRate, card: this.rules.seal.card,
    }, this.rules);
  }

  /** Everything the player may do this turn, with effectiveness against the creature out now. */
  options() {
    const ally = this.ally;
    const foeType = this.typeOf(this.foe);
    const trapped = Boolean(ally.status && this.rules.statuses[ally.status].trapped);
    const surgeId = this.roster.species(ally.speciesId).surge;
    return {
      moves: ally.moves.map((id) => this.moveView(id, foeType)),
      basic: this.moveView('strike', foeType),
      surge: surgeId ? { ...this.moveView(surgeId, foeType, ally, true), ready: ally.bond >= this.rules.bond.max } : null,
      focus: this.st(ally).focus, focusMax: this.rules.focus.max,
      seal: this.wild ? { cards: this.cards, chance: this.sealChance() } : null,
      switches: this.party.map((m, index) => ({
        index, ...this.summary(m), available: index !== this.allyIndex && m.hp > 0 && !trapped,
      })),
      flee: this.canFlee && !trapped,
      trapped,
      intent: this.intent,
    };
  }

  *start() {
    yield { type: 'start', ally: this.view('ally'), foe: this.view('foe'), wild: this.wild, opening: this.opening };
    yield* this.chooseIntent();
    if (this.opening === 'charged') {
      // It charged you in the world, so it lands the first blow - brace for it.
      yield { type: 'opening', opening: 'charged' };
      yield* this.useMove('foe', this.intent.moveId);
      yield* this.resolveFaints();
      if (!this.over) yield* this.chooseIntent();
    } else if (this.opening === 'ambush') {
      yield { type: 'opening', opening: 'ambush' };
    }
  }

  *turn(action) {
    if (this.over) return;
    const invalid = this.check(action);
    if (invalid) { yield { type: 'invalid', reason: invalid }; return; }
    this.turns += 1;
    const foeMove = this.intent.moveId;
    // An ambush costs the foe its first action.
    const foeActs = !this.skipFoeTurn;
    this.skipFoeTurn = false;

    if (action.kind === 'move' || action.kind === 'surge') {
      const surge = action.kind === 'surge';
      const moveId = surge ? this.roster.species(this.ally.speciesId).surge : action.moveId;
      const order = foeActs ? this.order(this.moveOf(moveId, this.ally), this.moveOf(foeMove, this.foe)) : ['ally'];
      for (const side of order) {
        if (side === 'ally') yield* this.useMove('ally', moveId, surge);
        else yield* this.useMove('foe', foeMove);
        if (this.ally.hp <= 0 || this.foe.hp <= 0) break;
        yield* this.phaseCheck();
      }
    } else {
      if (action.kind === 'seal') yield* this.seal();
      else if (action.kind === 'switch') yield* this.switchTo(action.index);
      else if (action.kind === 'flee') yield* this.flee();
      // Sealing, switching and fleeing spend the turn; the foe still acts.
      if (!this.over && foeActs) yield* this.useMove('foe', foeMove);
    }

    if (!this.over) yield* this.phaseCheck();
    if (!this.over) yield* this.resolveFaints();
    if (!this.over) yield* this.endOfTurn();
    if (!this.over) yield* this.phaseCheck();
    if (!this.over) yield* this.resolveFaints();
    if (!this.over) yield* this.chooseIntent();
  }

  /** A guardian passes each HP threshold once: it grows stronger and changes its moves. */
  *phaseCheck() {
    const foe = this.foes[0];
    if (this.foeIndex !== 0 || foe.hp <= 0) return;
    while (this.phases.length && foe.hp / this.roster.stats(foe).hp <= this.phases[0].at) {
      const p = this.phases.shift();
      foe.boost = p.boost;
      if (p.moves) foe.moves = [...p.moves];
      yield { type: 'phase', index: p.index, text: p.text, foe: this.view('foe') };
    }
  }

  /** Why an action is not allowed, or null. */
  check(action) {
    const ally = this.ally;
    const trapped = Boolean(ally.status && this.rules.statuses[ally.status].trapped);
    switch (action.kind) {
      case 'move': {
        if (action.moveId !== 'strike' && !ally.moves.includes(action.moveId)) return 'unknown move';
        return this.st(ally).focus >= this.moveOf(action.moveId, ally).cost ? null : 'not enough focus';
      }
      case 'surge': return this.roster.species(ally.speciesId).surge && ally.bond >= this.rules.bond.max ? null : 'bond not full';
      case 'seal': return this.wild && this.cards > 0 ? null : 'no seal';
      case 'switch': {
        const m = this.party[action.index];
        if (trapped) return 'rooted';
        return m && m.hp > 0 && action.index !== this.allyIndex ? null : 'cannot switch';
      }
      case 'flee': return this.canFlee && !trapped ? null : 'cannot flee';
      default: return 'unknown action';
    }
  }

  /** Priority first, then speed, then a coin. */
  order(allyMove, foeMove) {
    if (allyMove.priority !== foeMove.priority) return allyMove.priority > foeMove.priority ? ['ally', 'foe'] : ['foe', 'ally'];
    const a = this.speed(this.ally);
    const f = this.speed(this.foe);
    if (a !== f) return a > f ? ['ally', 'foe'] : ['foe', 'ally'];
    return this.rng() < 0.5 ? ['ally', 'foe'] : ['foe', 'ally'];
  }

  /** The foe decides its next move now and shows its type: the intent the player can read. */
  *chooseIntent() {
    const foe = this.foe;
    const allyType = this.typeOf(this.ally);
    // Only what it can pay for; the basic Strike is always there.
    const focus = this.st(foe).focus;
    const ids = [...foe.moves, 'strike'].filter((id) => this.moveOf(id, foe).cost <= focus);
    const weights = ids.map((id) => {
      const mv = this.moveOf(id, foe);
      if (!mv.power) return 30;
      return mv.power * (mv.hits || 1) * this.roster.typeMultiplier(mv.type, allyType) * (mv.type === this.typeOf(foe) ? this.rules.stab : 1);
    });
    let roll = this.rng() * weights.reduce((s, w) => s + w, 0);
    let index = weights.findIndex((w) => (roll -= w) <= 0);
    if (index < 0) index = weights.length - 1;
    const mv = this.moveOf(ids[index], foe);
    this.intent = { moveId: mv.id, name: mv.name, moveType: mv.type, ring: mv.ring, hits: mv.hits, power: mv.power };
    yield { type: 'intent', ...this.intent };
  }

  *focusGain(side, n) {
    const s = this.st(this.of(side));
    const before = s.focus;
    s.focus = Math.max(0, Math.min(this.rules.focus.max, before + n));
    if (s.focus !== before) yield { type: 'focus', side, focus: s.focus, gained: s.focus - before, max: this.rules.focus.max };
  }

  /** One hit's damage, before timing. */
  damage(attacker, defender, move) {
    const multiplier = this.roster.typeMultiplier(move.type, this.typeOf(defender));
    const crit = this.rng() < this.rules.crit.chance;
    const a = this.roster.stats(attacker);
    const d = this.roster.stats(defender);
    const sa = this.st(attacker);
    const sd = this.st(defender);
    const atk = a.atk * (attacker.status === 'burn' ? this.rules.statuses.burn.attack : 1) * this.stageMult(sa.atk);
    const def = d.def * this.stageMult(sd.def);
    let amount = rollDamage({ level: attacker.level, power: move.power, atk, def, multiplier, crit }, this.rules, this.rng);
    if (move.type === this.typeOf(attacker)) amount *= this.rules.stab;
    if (sd.broken) amount *= this.rules.breakBar.broken;
    return { amount, multiplier, crit, maxHp: d.hp };
  }

  /** Fills the foe's Break bar; full, it is Broken. */
  *fillBreak(n) {
    const s = this.st(this.foe);
    if (s.broken || n <= 0 || this.foe.hp <= 0) return;
    s.brk = Math.min(this.rules.breakBar.max, s.brk + n);
    yield { type: 'break-fill', side: 'foe', breakBar: s.brk, max: this.rules.breakBar.max };
    if (s.brk >= this.rules.breakBar.max) { s.broken = true; yield { type: 'break', side: 'foe' }; }
  }

  *useMove(side, moveId, surge = false) {
    const attacker = this.of(side);
    const target = this.other(side);
    const defender = this.of(target);
    const move = this.moveOf(moveId, attacker);
    const sa = this.st(attacker);
    const bond = this.rules.bond;
    const brk = this.rules.breakBar;

    // A Broken foe loses this action and gets back up.
    if (side === 'foe' && sa.broken) {
      sa.broken = false;
      sa.brk = 0;
      yield { type: 'broken-skip', side };
      return;
    }
    if (surge) attacker.bond = 0;
    else if (move.cost) sa.focus = Math.max(0, sa.focus - move.cost);
    if (side === 'ally') attacker.tallies.uses[move.type] = (attacker.tallies.uses[move.type] || 0) + 1;

    const hits = move.hits || 1;
    yield { type: 'use', side, target, moveId, name: move.name, moveType: move.type, surge, hits, ring: move.ring, cost: surge ? 0 : move.cost, focus: sa.focus };
    if (this.rng() * 100 >= move.accuracy) {
      yield { type: 'miss', side, target, moveId };
      return;
    }

    if (!move.power) { yield* this.support(side, move); yield* this.focusGain(side, move.gain || 0); return; }

    // The rings: the player strikes with their own attacks and braces against the foe's, once per hit.
    const role = side === 'ally' ? 'strike' : 'brace';
    const speed = this.rules.ringSpeeds[move.ring] || {};
    let good = false;
    let parries = 0;
    let landed = 0;
    for (let i = 0; i < hits && defender.hp > 0 && attacker.hp > 0; i += 1) {
      const grade = (yield { type: 'timing', role, side, target, moveId, moveType: move.type, surge, ring: move.ring, speed, hit: i, hits }) || 'plain';
      const hit = this.damage(attacker, defender, move);
      const parry = role === 'brace' && grade === 'perfect';
      const dodge = role === 'brace' && grade === 'resonant';
      let amount = hit.amount * (role === 'strike' ? strikeMultiplier(grade, this.rules) : 1 - braceReduction(grade, this.rules));
      amount = parry ? 0 : Math.max(1, Math.round(amount));
      defender.hp = Math.max(0, defender.hp - amount);
      landed += 1;
      if (parry) parries += 1;
      if (role === 'strike' && (grade === 'perfect' || grade === 'resonant')) good = true;
      if (role === 'strike' && grade === 'perfect') attacker.tallies.perfects += 1;
      if (target === 'ally' && defender.hp <= 0) defender.tallies.fainted += 1;
      yield {
        type: 'hit', side: target, by: side, moveId, moveType: move.type, amount, crit: hit.crit, multiplier: hit.multiplier, grade, role,
        hp: defender.hp, maxHp: hit.maxHp, surge, hit: i, hits, parry, dodge, broken: this.st(defender).broken,
      };

      const gained = role === 'strike'
        ? (surge ? 0 : grade === 'perfect' ? bond.strikePerfect : grade === 'resonant' ? bond.strikeResonant : 0)
        : (grade === 'perfect' ? bond.bracePerfect : 0);
      if (gained && this.ally.hp > 0) {
        const before = this.ally.bond;
        this.ally.bond = Math.min(bond.max, before + Math.round(gained / hits));
        if (this.ally.bond !== before) {
          yield { type: 'bond', side: 'ally', bond: this.ally.bond, gained: this.ally.bond - before, ready: this.ally.bond >= bond.max };
        }
      }
      if (role === 'strike') {
        const fill = (hit.multiplier > 1 ? brk.strong / hits : 0) + (grade === 'perfect' ? brk.perfect : grade === 'resonant' ? brk.resonant : 0);
        yield* this.fillBreak(Math.round(fill));
      }
    }

    // Focus: light moves give it back, a good strike adds one, a parry adds one.
    yield* this.focusGain(side, (move.gain || 0) + (good ? this.rules.focus.strikeGood : 0));
    if (parries) yield* this.focusGain(target, this.rules.focus.parry * parries);

    if (move.effect?.status && defender.hp > 0 && !defender.status && this.rng() < move.effect.chance) {
      defender.status = move.effect.status;
      defender.statusTurns = this.rules.statuses[move.effect.status].turns;
      yield { type: 'status', side: target, status: defender.status };
    }
    if (defender.hp <= 0) { yield { type: 'faint', side: target }; return; }

    // Every hit parried: a free counter-hit in the parrier's own type.
    if (parries && parries === landed && attacker.hp > 0) {
      const counter = { type: this.typeOf(defender), power: this.rules.counter.power };
      const hit = this.damage(defender, attacker, counter);
      const amount = Math.max(1, Math.round(hit.amount));
      attacker.hp = Math.max(0, attacker.hp - amount);
      yield { type: 'counter', side, by: target, amount, crit: hit.crit, multiplier: hit.multiplier, hp: attacker.hp, maxHp: hit.maxHp, moveType: counter.type };
      if (side === 'foe') yield* this.fillBreak(brk.perfect);
      if (attacker.hp <= 0) {
        if (side === 'ally') attacker.tallies.fainted += 1;
        yield { type: 'faint', side };
      }
    }
  }

  /** A power-0 move: a stat stage, a heal or Focus. It always lands. */
  *support(side, move) {
    const e = move.effect || {};
    if (e.stat) {
      const who = e.who === 'foe' ? this.other(side) : side;
      const s = this.st(this.of(who));
      const before = s[e.stat];
      s[e.stat] = Math.max(-this.rules.stage.max, Math.min(this.rules.stage.max, before + e.by));
      yield { type: 'stage', side: who, stat: e.stat, by: s[e.stat] - before, stage: s[e.stat], moveType: move.type };
    }
    if (e.heal) {
      const m = this.of(side);
      const maxHp = this.roster.stats(m).hp;
      const amount = Math.min(maxHp - m.hp, Math.round(maxHp * e.heal));
      m.hp += amount;
      yield { type: 'heal', side, amount, hp: m.hp, maxHp, moveType: move.type };
    }
    if (e.focus) yield* this.focusGain(side, e.focus);
  }

  *endOfTurn() {
    for (const side of ['ally', 'foe']) {
      const m = this.of(side);
      if (!m.status || m.hp <= 0) continue;
      const rule = this.rules.statuses[m.status];
      if (rule.tick) {
        const maxHp = this.roster.stats(m).hp;
        const amount = Math.max(1, Math.floor(maxHp * rule.tick));
        m.hp = Math.max(0, m.hp - amount);
        yield { type: 'status-tick', side, status: m.status, amount, hp: m.hp, maxHp };
        const other = this.of(this.other(side));
        if (rule.drains && other.hp > 0) {
          const otherMax = this.roster.stats(other).hp;
          const healed = Math.min(amount, otherMax - other.hp);
          if (healed > 0) {
            other.hp += healed;
            yield { type: 'drain', side: this.other(side), amount: healed, hp: other.hp, maxHp: otherMax };
          }
        }
        if (m.hp <= 0) {
          if (side === 'ally') m.tallies.fainted += 1;
          yield { type: 'faint', side };
          continue;
        }
      }
      m.statusTurns -= 1;
      if (m.statusTurns <= 0) {
        yield { type: 'status-end', side, status: m.status };
        m.status = null;
      }
    }
  }

  *resolveFaints() {
    if (this.foe.hp <= 0) {
      yield* this.awardXp();
      const next = this.foes.findIndex((m, i) => i > this.foeIndex && m.hp > 0);
      if (next < 0) { yield* this.finish('win'); return; }
      this.foeIndex = next;
      this.resetStages(this.foe);
      this.participants = new Set([this.allyIndex]);
      yield { type: 'send-out', side: 'foe', foe: this.view('foe') };
    }
    if (this.ally.hp <= 0) {
      const alive = this.party.map((m, i) => (m.hp > 0 ? i : -1)).filter((i) => i >= 0);
      if (!alive.length) { yield* this.finish('lose'); return; }
      const choice = yield { type: 'choose-replacement', options: alive.map((index) => ({ index, ...this.summary(this.party[index]) })) };
      this.allyIndex = alive.includes(choice) ? choice : alive[0];
      this.resetStages(this.ally);
      this.participants.add(this.allyIndex);
      yield { type: 'send-out', side: 'ally', ally: this.view('ally') };
    }
  }

  resetStages(m) { const s = this.st(m); s.atk = 0; s.def = 0; }

  *awardXp() {
    const amount = this.roster.xpReward(this.foe);
    for (const index of this.participants) {
      const m = this.party[index];
      if (!m || m.hp <= 0) continue;
      const name = this.summary(m).name;
      const levels = this.roster.gainXp(m, amount, { ask: true });
      yield { type: 'xp', index, name, amount, xp: m.xp, level: m.level };
      for (const step of levels) {
        yield { type: 'level', index, name, level: step.level, hp: m.hp, maxHp: this.roster.stats(m).hp };
        yield* this.teach(index, m, step.learned);
      }
    }
  }

  /**
   * Announces new moves. One waiting on a full list asks the player which move to forget
   * (`choose-forget`, answered with a move index, or -1 to keep the old moves); no answer - the
   * sims, scripted checks - forgets the oldest, as before.
   */
  *teach(index, m, learned) {
    const name = this.summary(m).name;
    for (const entry of learned) {
      let { moveId, replaced, skipped } = entry;
      if (entry.pending) {
        const options = m.moves.map((id, i) => { const mv = this.roster.move(id); return { index: i, id, name: mv.name, type: mv.type, power: mv.power, hits: mv.hits ?? 1, cost: mv.cost ?? 0 }; });
        const mv = this.roster.move(moveId);
        const pick = yield { type: 'choose-forget', index, name, moveId, moveName: mv.name, move: { type: mv.type, power: mv.power, hits: mv.hits ?? 1, cost: mv.cost ?? 0, desc: mv.desc }, options };
        ({ replaced, skipped } = this.roster.learn(m, moveId, Number.isInteger(pick) ? pick : 0));
      }
      if (skipped) { yield { type: 'learn-skipped', index, name, moveId, moveName: this.roster.move(moveId).name }; continue; }
      yield { type: 'learn', index, name, moveId, moveName: this.roster.move(moveId).name, replaced: replaced && this.roster.move(replaced).name };
    }
  }

  *switchTo(index) {
    yield { type: 'recall', side: 'ally', ally: this.view('ally') };
    this.allyIndex = index;
    this.resetStages(this.ally);
    this.participants.add(index);
    yield { type: 'send-out', side: 'ally', ally: this.view('ally') };
  }

  *flee() {
    this.fleeAttempts += 1;
    const chance = fleeChance({ allySpeed: this.speed(this.ally), foeSpeed: this.speed(this.foe), attempts: this.fleeAttempts }, this.rules);
    const escaped = this.rng() < chance;
    yield { type: 'flee', escaped, chance };
    if (escaped) yield* this.finish('fled');
  }

  *seal() {
    this.cards -= 1;
    yield { type: 'seal-throw', cards: this.cards };
    const grade = (yield { type: 'timing', role: 'seal', side: 'ally', target: 'foe' }) || 'plain';
    const chance = Math.min(this.rules.catch.max, this.sealChance() * sealMultiplier(grade, this.rules));
    const roll = this.rng();
    const sealed = roll < chance;
    const total = this.rules.seal.shakes;
    // A near miss holds for longer before it breaks: the wait is the tension.
    const shakes = sealed ? total : Math.min(total - 1, Math.floor((chance / roll) * total));
    yield { type: 'seal-grade', grade, chance };
    for (let i = 0; i < shakes; i += 1) yield { type: 'seal-shake', index: i, of: total };
    if (!sealed) {
      yield { type: 'seal-break' };
      return;
    }
    this.caught = this.foe;
    this.foe.status = null;
    this.foe.statusTurns = 0;
    this.foe.bond = 0;
    yield { type: 'sealed', foe: this.view('foe') };
    yield* this.awardXp();
    yield* this.finish('sealed');
  }

  *finish(result) {
    this.over = true;
    this.result = result;
    const won = result === 'win' || result === 'sealed';
    const { period, weather, zone } = this.context;
    for (const index of this.participants) {
      const t = this.party[index]?.tallies;
      if (!t) continue;
      if (zone) t.zoneFights[zone] = (t.zoneFights[zone] || 0) + 1;
      if (!won) continue;
      t.wins += 1;
      if (period === 'night') t.winsNight += 1;
      else t.winsDay += 1;
      if (weather === 'rain') t.winsRain += 1;
    }
    if (won) {
      for (const [index, m] of this.party.entries()) {
        const earned = m.hp > 0 ? this.roster.evolutionChoices(m) : [];
        if (!earned.length) continue;
        let to = earned[0].to;
        if (earned.length > 1) {
          const picked = yield { type: 'choose-evolution', index, name: this.summary(m).name, options: earned };
          if (earned.some((b) => b.to === picked)) to = picked;
        }
        const from = this.summary(m);
        const learned = this.roster.evolve(m, to, { ask: true });
        yield { type: 'evolve', index, from, to: this.summary(m), active: index === this.allyIndex };
        yield* this.teach(index, m, learned);
      }
    }
    yield { type: 'end', result, caught: this.caught ? this.summary(this.caught) : null };
  }
}

// A Resonance battle, staged where the encounter happened. The engine decides; this file shows it.
// It plays each engine event as animation, effects, sound and narration, runs the timing rings
// that answer the engine's timing requests, and turns the player's input into choices.
//
// Everything waits on simulated time advanced by update(), never on requestAnimationFrame. Timing
// rings grade presses by the key event's own timestamp, so frame rate never moves a window.
import * as THREE from 'three/webgpu';
import beh from '../../data/behaviour.json';
import motion from '../../data/motion.json';
import moves from '../../data/moves.json';
import { Battle } from './engine.js';
import { gradePress, ringClock, ringRaw } from './formulas.js';
import { BattleHelp, assistRing } from '../ui/battleHelp.js';
import { roster, rules, stage, progression } from './data.js';
import { Arena } from './arena.js';
import { Vfx } from './vfx.js';
import { BattleUI } from '../ui/battle.js';
import { Kit } from '../art/buildings.js';
import { chain } from '../world/landmarks.js';
import village from '../../data/emberwick.json';

const T = stage.text;
const P = stage.particles;
const STATUS_PRESET = { burn: 'fire', soak: 'water', root: 'grass' };
const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');

export class BattleMode {
  constructor(game) {
    this.game = game;
    this.arena = new Arena(game);
    this.vfx = new Vfx(game.gfx.scene);
    this.arena.vfx = this.vfx;
    this.sfx = game.sfx;
    this.ui = new BattleUI(document.getElementById('ui'), game.sfx);
    this.ui.input = game.input;
    this.ui.help = new BattleHelp(this.ui.el, game);
    this.active = false;
    this.clock = 0;
    this.waits = [];
    this.ring = null;
    this.battle = null;
    // Scripted checks: a grade for every ring, and a function that picks each action.
    this.autoGrade = null;
    this.autoChoose = null;
    this.autoEvolve = null;
    this.autoForget = null;
    this.log = [];
  }

  // --- simulated-time waits --------------------------------------------------------------------

  wait(seconds, skippable = false) {
    return new Promise((resolve) => this.waits.push({ at: this.clock + seconds, resolve, skippable }));
  }

  /** A narration beat the player can hurry along with Confirm. */
  beat(seconds) { return this.wait(seconds, true); }

  after(seconds, fn) { this.wait(seconds).then(fn); }

  // --- mode lifecycle --------------------------------------------------------------------------

  async enter({ creature, ambush, charged, guardian = null }) {
    const g = this.game;
    this.guardian = guardian;
    this.active = true;
    this.clock = 0;
    this.waits = [];
    this.ring = null;
    this.outcome = null;
    this.creature = creature;
    this.log = [];

    document.exitPointerLock?.();
    g.input.pointerLock = false;
    g.player.frozen = true;
    g.player.cameraLocked = true;
    g.player.crouching = false;
    if (!g.party.some((m) => m.hp > 0)) for (const m of g.party) roster.heal(m);

    const foe = roster.create(creature.speciesId, creature.level);
    g.seen.add(creature.speciesId);
    this.battle = new Battle({
      roster, rules, party: g.party, foes: [foe], rng: Math.random, wild: !guardian, canFlee: !guardian,
      phases: guardian?.phases ?? [],
      cards: g.inventory.sealCards, opening: ambush ? 'ambush' : charged ? 'charged' : null,
      context: {
        period: g.wild.period(),
        weather: g.weather,
        zone: g.field.zoneAt(creature.position.x, creature.position.z)?.id ?? null,
      },
    });

    this.arena.spawn('ally', this.battle.ally.speciesId);
    this.arena.spawn('foe', foe.speciesId);
    this.arena.setup(g.player.position, creature.position);
    g.player.placeAt(this.arena.apprentice, this.arena.facing.ally);
    // The fight may have moved off a house; hide wild creatures near the arena's real centre.
    g.grass.setClearing(this.arena.centre.x, this.arena.centre.z, stage.layout.grassRadius, stage.layout.grassHeight);
    g.player.bondLevel = this.battle.ally.bond / rules.bond.max;
    if (guardian) this.chainGuardian(guardian.chains);

    creature.group.visible = false;
    if (g.companion.built) g.companion.built.group.visible = false;
    this.hidden = g.wild.creatures.filter((c) => c !== creature && c.group.visible && c.position.distanceTo(this.arena.centre) < stage.layout.hideRadius);
    for (const c of this.hidden) c.group.visible = false;

    this.run();
  }

  async exit() {
    const g = this.game;
    const { result, caught } = this.outcome || { result: 'fled', caught: null };
    g.inventory.sealCards = this.battle.cards;
    if (caught) {
      (g.party.length < progression.partySize ? g.party : g.storage).push(caught);
      g.caught.add(caught.speciesId);
    }
    for (const m of g.party) g.caught.add(m.speciesId);

    const creature = this.creature;
    for (const c of this.chains ?? []) { c.removeFromParent(); c.geometry.dispose(); }
    this.chains = null;
    if (this.guardian) {
      // The guardian is not a wild creature: it goes back to its dais unless it was calmed.
      if (result !== 'win') creature.group.visible = true;
    } else if (result === 'win' || result === 'sealed') {
      g.wild.remove(creature);
    } else {
      creature.group.visible = true;
      creature.engaged = false;
      creature.cooldown = beh.engageCooldown;
      creature.aware = false;
      creature.noticed = 0;
      creature.set('wander');
    }
    for (const c of this.hidden) c.group.visible = true;
    this.hidden = [];

    this.arena.clear();
    this.vfx.clear();
    this.ui.hide();
    g.grass.setClearing(0, 0, 0);

    if (result === 'lose') {
      for (const m of g.party) roster.heal(m);
      const [x, z] = g.spawn;
      g.player.placeAt(new THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI);
    }
    const lead = g.party[0];
    g.companion.setSpecies(lead.speciesId);
    g.player.frozen = false;
    g.player.cameraLocked = false;
    g.player.bondLevel = lead.bond / rules.bond.max;
    g.player.cam.current.copy(g.gfx.camera.position);
    g.player.cam.yaw = g.player.facing + Math.PI;
    g.input.pointerLock = true;
    this.active = false;
  }

  async run() {
    try {
      await this.play(this.battle.start());
      while (!this.battle.over) {
        const action = await this.choose();
        await this.play(this.battle.turn(action));
      }
    } catch (err) {
      console.error('[battle]', err);
      this.ui.message(`Something went wrong: ${err.message}`);
      await this.wait(2);
    }
    await this.finish();
  }

  async play(events) {
    let step = events.next();
    while (!step.done) {
      this.log.push(step.value.type);
      const answer = await this.present(step.value);
      step = events.next(answer);
    }
  }

  async choose() {
    const b = this.battle;
    this.ui.message(fill(T.choose, { name: b.view('ally').name }));
    if (this.autoChoose) {
      await this.wait(0.25);
      return this.autoChoose(b.options(), b);
    }
    return this.ui.choose(b.options(), b.view('ally'));
  }

  /** Three chains from the guardian's body to the ground behind it; each phase snaps one. */
  chainGuardian(C) {
    const a = this.arena;
    const body = a.point('foe', 0.45);
    this.chains = [-0.9, 0, 0.9].map((turn) => {
      const dir = a.axis.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      const end = a.ground(a.spots.foe.clone().addScaledVector(dir, C.reach));
      const kit = new Kit(village.colors);
      chain(kit, body, end, C.sag, C.link);
      const mesh = new THREE.Mesh(kit.merge(), this.game.village.material);
      mesh.userData.mid = body.clone().lerp(end, 0.5);
      this.game.gfx.scene.add(mesh);
      return mesh;
    });
  }

  async finish() {
    const b = this.battle;
    const result = b.result || 'fled';
    let [title, sub] = T.banner[result];
    if (this.guardian && result === 'win') {
      [title, sub] = this.guardian.text.banner;
      this.game.flags.guardianCalmed = true;
    }
    this.ui.banner(title, fill(sub, { foe: b.view('foe').name }));
    this.sfx.play(result === 'lose' ? 'lose' : 'win');
    this.outcome = { result, caught: b.caught };
    await this.beat(stage.timing.banner);
    this.ui.hideBanner();
    await this.game.modes.set('explore');
  }

  // --- per step --------------------------------------------------------------------------------

  update(dt) {
    if (!this.active) return;
    this.clock += dt;
    const input = this.game.input;
    if (this.ring) this.updateRing(input);
    else if (!this.ui.handleInput(input) && input.pressed('confirm')) {
      for (const w of this.waits) if (w.skippable) w.at = this.clock;
    }
    const due = this.waits.filter((w) => this.clock >= w.at);
    if (due.length) {
      this.waits = this.waits.filter((w) => this.clock < w.at);
      for (const w of due) w.resolve();
    }
    const sdt = this.arena.update(dt);
    this.vfx.update(sdt, dt);
  }

  render(frameDt) {
    if (!this.active || !this.arena.spots) return;
    this.arena.render(frameDt);
    if (this.ring) this.ui.drawRing(ringClock(this.ringElapsed(), this.ring.speed), this.arena.screen(this.arena.point(this.ring.target, 0.55)));
  }

  // --- timing rings ----------------------------------------------------------------------------

  ringElapsed() {
    const r = this.ring;
    return Math.max(performance.now() - r.startWall, (this.clock - r.startClock) * 1000);
  }

  runRing(ev) {
    return new Promise((resolve) => {
      this.ring = {
        role: ev.role, target: ev.target, startWall: performance.now(), startClock: this.clock,
        pressMs: null, grade: null, resolveAt: null, resolve, speed: ev.speed || {},
      };
      this.ui.showRing(ev.role, this.ringRules());
      if (ev.role === 'seal') this.countIn(this.ring);
    });
  }

  /**
   * The Seal Card's count-in: a tick on each beat of battle.json seal.countIn (the last on the
   * impact), the ring pulsing and the card brightening, so the press is on a rhythm, not a reaction.
   */
  countIn(r) {
    const beats = rules.seal.countIn;
    const g = this.game;
    const throws = (g.flags.sealThrows = (g.flags.sealThrows || 0) + 1);
    if (throws <= rules.seal.bigHintTimes) this.ui.bigRingHint(T.sealBeatHint);
    beats.forEach((beat, i) => {
      const at = ringRaw(rules.ring.impactMs + beat, r.speed) - (performance.now() - r.startWall);
      setTimeout(() => {
        if (this.ring !== r) return;   // already pressed and resolved
        this.sfx.play(i === beats.length - 1 ? 'countGo' : 'countTick');
        this.ui.ringBeat();
        if (r.pressMs === null) this.vfx.glowCard((i + 1) / beats.length * 0.5);
        this.beats = (this.beats || 0) + 1;
      }, Math.max(0, at));
    });
  }

  /** The windows this ring is graded on: the standard ring, or widened by the Timing assist. */
  ringRules() { return assistRing(rules.ring, this.game.settings?.timingAssist, rules.assist.wider); }

  updateRing(input) {
    const r = this.ring;
    const ring = this.ringRules();
    const auto = this.autoGrade ?? (this.game.settings?.timingAssist === 'auto' ? 'resonant' : null);
    // Real ms since the ring appeared; t is the same moment on the standard ring (a move's speed
    // stretches it, a feint holds it still), which is what the windows are measured on.
    const elapsed = this.ringElapsed();
    const t = ringClock(elapsed, r.speed);
    if (r.pressMs === null) {
      let pressAt = null;
      if (auto) {
        const at = { perfect: ring.impactMs, resonant: ring.resonant[0] + 10, early: ring.earliestPress / 2 }[auto];
        if (at !== undefined && t >= at) pressAt = r.startWall + ringRaw(at, r.speed);
      } else if (input.pressed('resonate')) {
        pressAt = input.pressedAt('resonate') ?? performance.now();
      }
      if (pressAt !== null) {
        r.pressMs = Math.max(0, pressAt - r.startWall);
        r.grade = gradePress(ringClock(r.pressMs, r.speed), ring);
        // A good press lands now; anything else lands when the ring closes.
        r.resolveAt = r.grade === 'perfect' || r.grade === 'resonant' ? r.pressMs : Math.max(r.pressMs, ringRaw(ring.impactMs, r.speed));
        this.onPress(r);
      }
    }
    if (r.resolveAt === null && t >= ring.resonant[1]) {
      r.grade = 'plain';
      r.resolveAt = elapsed;
    }
    if (r.resolveAt !== null && elapsed >= r.resolveAt) {
      this.ring = null;
      this.ui.hideRing();
      r.resolve(r.grade);
    }
  }

  onPress(r) {
    const pos = this.arena.screen(this.arena.point(r.target, 1.0));
    this.ui.ringPressed(r.role, r.grade, pos);
    const good = r.grade === 'perfect' || r.grade === 'resonant';
    if (r.grade === 'early') this.sfx.play('early');
    if (r.role === 'brace') {
      if (good) {
        this.vfx.shieldAt(this.arena.point('ally', 0.5), this.arena.axis, r.grade === 'perfect' ? 1 : 0.6);
        this.sfx.play(r.grade === 'perfect' ? 'guardPerfect' : 'guard');
      }
    } else if (good) {
      this.sfx.play(r.grade === 'perfect' ? 'chimePerfect' : 'chimeResonant');
      if (r.role === 'seal') this.vfx.glowCard(r.grade === 'perfect' ? 1 : 0.6);
    }
  }

  handPoint() {
    const a = this.arena;
    const [side, up, forward] = stage.card.hand;
    return a.apprentice.clone().addScaledVector(a.side, side).add(new THREE.Vector3(0, up, 0)).addScaledVector(a.axis, forward);
  }

  // --- presenting events -----------------------------------------------------------------------

  async present(ev) {
    const b = this.battle;
    const { ui, arena, vfx, sfx } = this;
    const nameOf = (side) => b.view(side).name;
    const timing = stage.timing;
    switch (ev.type) {
      case 'start':
        ui.show(ev.ally, ev.foe);
        ui.message(this.guardian ? this.guardian.text.appear : fill(T.appear, { foe: ev.foe.name }));
        arena.play('foe', 'attack');
        sfx.play('whoosh', { gain: 0.5 });
        await this.beat(timing.intro);
        return undefined;

      case 'intent':
        ui.setIntent(ev);
        return undefined;

      case 'opening':
        ui.message(fill(T[ev.opening], { foe: nameOf('foe') }));
        sfx.play(ev.opening === 'ambush' ? 'confirm' : 'whoosh');
        await this.beat(timing.message);
        return undefined;

      case 'use':
        arena.sides[ev.side]?.built.face?.express('angry', 1.2);
        this.game.sound?.call(arena.sides[ev.side]?.size ?? 1, 'cry');
        arena.sides[ev.side]?.built.kick?.(motion.kicks.attack);
        ui.setIntent(null);
        ui.message(fill(ev.surge ? T.surge : T.use, { name: nameOf(ev.side), move: ev.name }));
        if (ev.surge) {
          vfx.burst(arena.point(ev.side, 0.5), 'bond', P.counts.bond * 2);
          sfx.play('bondFull');
        }
        await this.beat(timing.use);
        return undefined;

      case 'miss':
        arena.play(ev.side, 'attack');
        sfx.play('whoosh');
        ui.message(fill(T.miss, { name: nameOf(ev.side) }));
        await this.beat(timing.short);
        return undefined;

      case 'timing': {
        const impact = ringRaw(rules.ring.impactMs, ev.speed) / 1000;
        if (ev.role === 'seal') {
          this.game.player.anim.play('throw', { force: true });
          sfx.play('throw');
          const yaw = Math.atan2(arena.side.x, arena.side.z);
          vfx.throwCard(this.handPoint(), arena.point('foe', 0.55), impact, yaw);
        } else {
          // The move's own body motion (data/moveanim.json), its contact on the ring's impact.
          arena.perform(ev.side, moves[ev.moveId]?.anim, impact, ev.moveType);
          // The attack clip's contact frame lands on the ring's impact.
          this.after(Math.max(0, impact - timing.attackContact), () => {
            arena.play(ev.side, 'attack');
            sfx.play('whoosh', { gain: 0.5 });
          });
        }
        return this.runRing(ev);
      }

      case 'hit': {
        const grade = ev.role === 'strike' ? ev.grade : 'plain';
        const share = Math.min(1, ev.amount / ev.maxHp);
        arena.hitStop(ev.crit ? stage.hitStop.crit : stage.hitStop[grade] ?? stage.hitStop.plain);
        arena.punch((ev.crit ? stage.camera.punchCrit : stage.camera.punch) * (0.6 + share * 2));
        const at = arena.point(ev.side, 0.55);
        const other = ev.side === 'foe' ? 'ally' : 'foe';
        vfx.burst(at, ev.moveType, P.counts[grade] ?? P.counts.plain);
        vfx.signature(at, arena.point(ev.side, 0), ev.moveType, arena.point(other, 0.55), grade === 'perfect' || ev.crit ? 1.5 : 1);
        vfx.flashAt(at, stage.typeColors[ev.moveType]);
        // A Perfect strike cuts the camera in close on the attacker for a beat.
        if (grade === 'perfect' || ev.crit) arena.cut(other, stage.cut.seconds);
        arena.play(ev.side, 'hit');
        arena.sides[ev.side]?.built.face?.express('hurt', 0.8);
        arena.sides[ev.side]?.built.kick?.(motion.kicks.hit);
        sfx.play(ev.crit ? 'crit' : 'hit', { gain: 0.7 + share });
        if (ev.multiplier > 1) sfx.play('strong', { delay: 0.06 });
        else if (ev.multiplier < 1) sfx.play('weak', { delay: 0.06 });
        ui.refresh(b);
        ui.floater(arena.screen(arena.point(ev.side, 1.1)), ev.amount, ev);
        const notes = ev.parry ? [fill(T.parried, { name: nameOf(ev.side) })]
          : [ev.crit && T.crit, ev.multiplier > 1 && T.strong, ev.multiplier < 1 && T.weak].filter(Boolean);
        if (notes.length) ui.message(notes.join(' '));
        await this.beat(timing.hit);
        return undefined;
      }

      case 'bond':
        ui.refresh(b);
        vfx.burst(arena.point('ally', 0.6), 'bond', P.counts.bond);
        this.game.player.bondLevel = ev.bond / rules.bond.max;
        if (ev.ready) {
          sfx.play('bondFull');
          ui.message(fill(T.bondReady, { name: nameOf('ally') }));
          await this.beat(timing.message);
        }
        return undefined;

      case 'status':
        ui.refresh(b);
        vfx.burst(arena.point(ev.side, 0.5), STATUS_PRESET[ev.status], P.counts.status);
        sfx.play('status');
        ui.message(fill(T.status[ev.status], { name: nameOf(ev.side) }));
        await this.beat(timing.message);
        return undefined;

      case 'status-tick':
        vfx.burst(arena.point(ev.side, 0.5), STATUS_PRESET[ev.status], P.counts.tick);
        arena.play(ev.side, 'hit');
        sfx.play('hit', { gain: 0.4 });
        ui.refresh(b);
        ui.floater(arena.screen(arena.point(ev.side, 1.1)), ev.amount, { role: 'tick' });
        ui.message(fill(T.tick[ev.status] || '', { name: nameOf(ev.side) }));
        await this.beat(timing.short);
        return undefined;

      case 'drain': {
        const victim = b.other(ev.side);
        vfx.burst(arena.point(victim, 0.5), 'heal', P.counts.status, { toward: arena.point(ev.side, 0.5) });
        ui.refresh(b);
        ui.message(fill(T.drain, { name: nameOf(ev.side) }));
        await this.beat(timing.short);
        return undefined;
      }

      case 'status-end':
        ui.refresh(b);
        ui.message(fill(T.statusEnd, { name: nameOf(ev.side), status: rules.statuses[ev.status].name.toLowerCase() }));
        await this.beat(timing.short);
        return undefined;

      case 'faint':
        arena.sides[ev.side]?.built.face?.express('faint');
        this.game.sound?.call(arena.sides[ev.side]?.size ?? 1, 'faint');
        arena.play(ev.side, 'faint', { hold: true });
        sfx.play('faint');
        ui.message(fill(ev.side === 'foe' ? T.calmed : T.faint, { name: nameOf(ev.side) }));
        await this.beat(timing.faint);
        arena.vanish(ev.side);
        return undefined;

      case 'xp':
        sfx.play('xp');
        ui.message(fill(T.xp, ev));
        await this.beat(timing.short);
        return undefined;

      case 'level':
        if (ev.index === b.allyIndex) { arena.sides.ally?.built.face?.express('happy', 1.5); arena.sides.ally?.built.kick?.(motion.kicks.happy); }
        sfx.play('level');
        if (ev.index === b.allyIndex) vfx.burst(arena.point('ally', 0.3), 'level', P.counts.level);
        ui.refresh(b);
        ui.message(fill(T.level, ev));
        await this.beat(timing.message);
        return undefined;

      case 'learn':
        sfx.play('confirm');
        ui.message(ev.replaced
          ? fill(T.forgot, { name: ev.name, old: ev.replaced, move: ev.moveName })
          : fill(T.learn, { name: ev.name, move: ev.moveName }));
        await this.beat(timing.message);
        return undefined;

      case 'learn-skipped':
        sfx.play('back');
        ui.message(fill(T.learnSkipped, { name: ev.name, move: ev.moveName }));
        await this.beat(timing.message);
        return undefined;

      case 'choose-forget': {
        ui.message(fill(T.forgetAsk, { name: ev.name, move: ev.moveName }));
        // Scripted runs forget the oldest (no answer) unless a check sets autoForget (an index, -1 = keep).
        if (this.autoChoose) return this.autoForget ?? undefined;
        return ui.chooseForget(ev);
      }

      case 'choose-evolution': {
        ui.message(fill(T.choosePath, { name: ev.name }));
        // Checks drive this with battle.autoEvolve (a species id) so a run can take either path.
        if (this.autoChoose) return this.autoEvolve && ev.options.some((o) => o.to === this.autoEvolve) ? this.autoEvolve : ev.options[0].to;
        const i = await ui.chooseEvolution(ev.options);
        return (ev.options[i] ?? ev.options[0]).to;
      }

      case 'choose-replacement':
        ui.message(T.replace);
        if (this.autoChoose) return ev.options[0].index;
        return ui.chooseReplacement(ev.options);

      case 'recall':
        ui.message(fill(T.recall, { name: ev.ally.name }));
        arena.vanish('ally');
        sfx.play('back');
        await this.beat(timing.short);
        return undefined;

      case 'send-out': {
        const view = ev.ally || ev.foe;
        arena.spawn(ev.side, view.speciesId);
        sfx.play('confirm');
        ui.refresh(b);
        if (ev.side === 'ally') {
          ui.message(fill(T.go, { name: view.name }));
          this.game.player.bondLevel = view.bond / view.bondMax;
        }
        await this.beat(timing.short);
        return undefined;
      }

      case 'flee':
        sfx.play(ev.escaped ? 'flee' : 'weak');
        ui.message(ev.escaped ? T.fled : T.noFlee);
        await this.beat(timing.message);
        return undefined;

      case 'seal-throw':
        this.game.inventory.sealCards = ev.cards;
        ui.message(fill(T.throw, { cards: ev.cards }));
        await this.wait(0.35);
        return undefined;

      case 'seal-grade':
        // The creature is drawn into the card; the shakes decide whether it stays.
        vfx.flashAt(arena.point('foe', 0.55), stage.typeColors.origin);
        arena.vanish('foe');
        return undefined;

      case 'seal-shake':
        vfx.shakeCard();
        sfx.play('shake', { pitch: 1 + ev.index * 0.12 });
        await this.wait(timing.shake);
        return undefined;

      case 'sealed':
        vfx.sealCard();
        sfx.play('sealed');
        ui.message(fill(T.sealed, { foe: ev.foe.name }));
        await this.beat(timing.sealed);
        return undefined;

      case 'seal-break':
        vfx.breakCard();
        arena.appear('foe');
        arena.play('foe', 'attack');
        sfx.play('break');
        ui.message(fill(T.break, { foe: nameOf('foe') }));
        await this.beat(timing.message);
        return undefined;

      case 'evolve': {
        // The old form flares and shrinks away; the new one lands. The silhouette is the payoff.
        ui.message(fill(T.evolving, { name: ev.from.name }));
        sfx.play('bondFull');
        if (ev.active && arena.sides.ally) {
          const at = arena.point('ally', 0.5);
          vfx.burst(at, 'level', P.counts.level);
          vfx.flashAt(at, '#ffffff', stage.flash.evolveScale);
          await this.wait(timing.message);
          arena.vanish('ally');
          await this.wait(timing.popIn);
          arena.spawn('ally', ev.to.speciesId);
          const landed = arena.point('ally', 0.5);
          vfx.burst(landed, 'seal', P.counts.seal);
          vfx.flashAt(landed, '#fff4d0', stage.flash.evolveScale);
        } else {
          await this.wait(timing.message);
        }
        sfx.play('sealed');
        this.game.caught.add(ev.to.speciesId);
        ui.refresh(b);
        ui.message(fill(T.evolved, { from: ev.from.name, to: ev.to.name }));
        await this.beat(timing.sealed);
        return undefined;
      }

      case 'phase': {
        // A chain snaps: the guardian flares, grows stronger and changes its moves.
        const c = this.chains?.[ev.index];
        const at = c ? c.userData.mid : arena.point('foe', 0.5);
        if (c) c.visible = false;
        vfx.burst(at, 'origin', P.counts.break);
        vfx.burst(arena.point('foe', 0.5), 'origin', P.counts.level);
        vfx.flashAt(arena.point('foe', 0.5), stage.typeColors.origin, stage.flash.evolveScale);
        arena.punch(stage.camera.punchCrit);
        arena.play('foe', 'attack');
        arena.sides.foe?.built.face?.express('angry', 2);
        this.game.sound?.call(arena.sides.foe?.size ?? 1.5, 'cry');
        sfx.play('break');
        ui.refresh(b);
        ui.message(ev.text);
        await this.beat(timing.message * 1.5);
        return undefined;
      }

      case 'focus':
        ui.refresh(b);
        return undefined;

      case 'break-fill':
        ui.refresh(b);
        ui.help.trigger('break-fill');
        return undefined;

      case 'break':
        ui.refresh(b);
        vfx.burst(arena.point('foe', 0.6), 'bond', P.counts.bond * 2);
        arena.punch(stage.camera.punchCrit);
        sfx.play('strong');
        ui.message(fill(T.broken, { name: nameOf('foe') }));
        await this.beat(timing.message);
        return undefined;

      case 'broken-skip':
        ui.setIntent(null);
        ui.refresh(b);
        arena.play(ev.side, 'hit');
        ui.message(fill(T.brokenSkip, { name: nameOf(ev.side) }));
        await this.beat(timing.message);
        return undefined;

      case 'counter': {
        const at = arena.point(ev.side, 0.55);
        arena.play(ev.by, 'attack');
        arena.play(ev.side, 'hit');
        arena.punch(stage.camera.punch);
        vfx.burst(at, ev.moveType, P.counts.resonant ?? P.counts.plain);
        vfx.flashAt(at, stage.typeColors[ev.moveType]);
        sfx.play('hit', { gain: 0.8 });
        ui.refresh(b);
        ui.floater(arena.screen(arena.point(ev.side, 1.1)), ev.amount, { role: 'strike', grade: 'resonant' });
        ui.message(fill(T.counter, { name: nameOf(ev.by) }));
        await this.beat(timing.hit);
        return undefined;
      }

      case 'stage':
        ui.refresh(b);
        vfx.burst(arena.point(ev.side, 0.5), ev.moveType, P.counts.status);
        sfx.play('status');
        ui.message(ev.by ? fill(ev.by > 0 ? T.stageUp : T.stageDown, { name: nameOf(ev.side), stat: T.statNames[ev.stat] })
          : fill(T.stageMax, { name: nameOf(ev.side), stat: T.statNames[ev.stat] }));
        await this.beat(timing.message);
        return undefined;

      case 'heal':
        ui.refresh(b);
        vfx.burst(arena.point(ev.side, 0.5), 'heal', P.counts.status);
        sfx.play('status');
        ui.message(fill(T.healed, { name: nameOf(ev.side), amount: ev.amount }));
        await this.beat(timing.message);
        return undefined;

      case 'invalid':
        console.warn('[battle] invalid action:', ev.reason);
        return undefined;

      default:
        return undefined;
    }
  }

  /** Compiles the effect shaders during boot, so the first hit never stalls a timing ring. */
  warm() {
    const cam = this.game.gfx.camera;
    const at = cam.position.clone().add(new THREE.Vector3(0, 0, -3).applyQuaternion(cam.quaternion));
    this.vfx.warmAt(at);
    this.game.gfx.render();
    this.vfx.clear();
  }
}

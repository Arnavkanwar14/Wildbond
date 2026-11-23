// The real-time command fight TRIAL, staged in the world with no cut: the follow camera stays
// yours, the apprentice walks, the companion and the wild creature are the fighters. The rules are
// src/battle/live.js; tuning and text are data/live.json. Opt-in with ?live (see main.js); the
// turn-based battle stays the game's fight. Fights stand-in creatures: nothing is written to the
// party, XP or bond; the save gets only flags.liveTipsSeen (the first-fight coach, src/ui/liveHelp.js).
import * as THREE from 'three/webgpu';
import live from '../../data/live.json';
import liveFoes from '../../data/live-foes.json';
import liveMoves from '../../data/live-moves.json';
import liveControls from '../../data/live-controls.json';
import liveCamera from '../../data/live-camera.json';
import camCfg from '../../data/camera.json';
import { frame as framing } from './live/framing.js';
import livePoses from '../../data/live-poses.json';
import { makePoses, makeOut } from './live/poses.js';
import { LiveHelp } from '../ui/liveHelp.js';
import liveTips from '../../data/live-tips.json';
import beh from '../../data/behaviour.json';
import { LiveFight } from './live.js';
import { ZoneFx } from './liveFx.js';
import { roster, rules, stage } from './data.js';
import { creatureExtent } from '../art/creatures.js';

const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const H = live.hud;
const CSS = `
.lv{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;font:600 14px/1.2 system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px #000a;z-index:5}
.lv[hidden]{display:none}
.lv-bars{display:flex;gap:28px}
.lv-bar{width:220px}.lv-bar b{display:block;margin-bottom:3px}
.lv-hp{height:9px;border-radius:5px;background:#0008;overflow:hidden}.lv-hp i{display:block;height:100%;background:#7fd08a;transition:width .15s}
.lv-foe .lv-hp i{background:#e0805e}
.lv-moves{display:flex;gap:8px}
.lv-move{position:relative;width:118px;padding:7px 8px 8px;border-radius:8px;background:#141c1acc;border:1px solid #ffffff2a;overflow:hidden}
.lv-move kbd{display:inline-block;min-width:18px;padding:1px 4px;margin-right:5px;border-radius:4px;background:#f4efe2;color:#141c1a;text-align:center;text-shadow:none}
.lv-move .cd{position:absolute;left:0;bottom:0;height:3px;background:#e7c46a}
.lv-move.cool{opacity:.55}.lv-move.act{border-color:#e7c46a}.lv-move.q{border-style:dashed;border-color:#e7c46a}
.lv-msg{max-width:640px;text-align:center;padding:5px 10px;border-radius:6px;background:#141c1a99}
.lv-parry{font-size:22px;letter-spacing:.06em;color:#ffe08a;min-height:26px}
.lv-over{position:fixed;transform:translate(-50%,-100%);pointer-events:none;font:600 12px/1.2 system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px #000a;text-align:center;z-index:4}
.lv-bond{width:220px;height:5px;margin-top:4px;border-radius:3px;background:#0008;overflow:hidden}.lv-bond i{display:block;height:100%;width:0;background:#e7c46a;transition:width .15s}
.lv-bond.full{box-shadow:0 0 8px #ffe08a}.lv-bond.full i{background:#ffe08a}
.lv-acts{display:flex;gap:10px;font-size:12px}.lv-acts span{padding:3px 7px;border-radius:5px;background:#141c1a99}.lv-acts span.cool{opacity:.45}.lv-acts span.ready{box-shadow:0 0 6px #ffe08a;color:#ffe08a}
.lv-acts kbd{display:inline-block;min-width:14px;padding:0 3px;margin-right:4px;border-radius:3px;background:#f4efe2;color:#141c1a;text-shadow:none}
.lv-over[hidden]{display:none}.lv-over .lv-hp{width:110px;height:6px;margin-top:3px}.lv-over .lv-hp i{background:#e0805e}
`;

export class LiveMode {
  constructor(game) {
    this.game = game;
    this.vfx = game.battle.vfx;
    this.active = false;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement('div');
    this.el.className = 'lv';
    this.el.hidden = true;
    this.el.innerHTML = `<div class="lv-parry"></div><div class="lv-bars"><div class="lv-bar lv-ally"><b></b><div class="lv-hp"><i></i></div><div class="lv-bond"><i></i></div></div><div class="lv-bar lv-foe"><b></b><div class="lv-hp"><i></i></div></div></div><div class="lv-moves"></div><div class="lv-acts"></div><div class="lv-msg"></div>`;
    document.getElementById('ui').appendChild(this.el);
    // The foe's HP over its head, and floating damage (battle.css .bt-float classes).
    this.over = document.createElement('div');
    this.over.className = 'lv-over';
    this.over.hidden = true;
    this.over.innerHTML = '<b></b><div class="lv-hp"><i></i></div>';
    document.getElementById('ui').appendChild(this.over);
    this.stop = 0;
    this.log = [];
    // Every zone shape on the ground; drawn once during the boot warm-up (main.js hides them after).
    this.zoneFx = new ZoneFx(game.gfx.scene, game.field);
    this.zoneFx.warm({ x: 0, z: 0 });
    // First-fight coaching: one tip at a time, never in the last moment before a hit (live-tips.json).
    this.help = new LiveHelp(game, document.getElementById('ui'), liveTips, live);
  }

  enter({ creature }) {
    const g = this.game;
    const lead = g.party[0];
    // The stand-in is the lead's LINE at the trial level: an evolved or caught lead fights as its
    // base form's kit (live.json kits), so the save's own creature is never touched.
    const line = roster.designs[lead.speciesId]?.line;
    const base = Object.keys(live.kits).find((id) => line && roster.designs[id]?.line === line && roster.designs[id]?.stage === 1) ?? (live.kits[lead.speciesId] ? lead.speciesId : live.defaultAlly);
    this.creature = creature;
    this.endIn = null;
    this.clear = null;
    this.log = [];
    this.anims = { ally: null, foe: null };
    const ally = roster.create(base, live.allyLevel);
    // Small species read as a speck at 8 m: scaled up as the turn arena does (arena.json layout).
    const SL = stage.layout;
    const foeScale = Math.min(SL.maxScale, Math.max(1, SL.minHeight / Math.max(0.05, creatureExtent(creature.built))));
    creature.group.scale.setScalar(foeScale);
    const foe = roster.create(creature.speciesId, live.foeLevel);
    const cp = g.companion.position;
    const pp = g.player.position;
    this.fight = new LiveFight({ roster, rules, live, foes: liveFoes, moves: liveMoves, controls: liveControls, ally, foe, temperament: creature.temperament ?? null,
      allyAt: { x: cp.x, z: cp.z }, foeAt: { x: creature.position.x, z: creature.position.z }, apprenticeAt: { x: pp.x, z: pp.z },
      // Body radii from the meshes, so a big body reaches from further out and the two never overlap.
      radii: { ally: this.radius(g.companion.built, 1), foe: this.radius(creature.built, foeScale) } });
    this.prev = { ally: { ...this.fight.ally.at }, foe: { ...this.fight.foe.at } };
    // Body language (live-poses.json): wind-ups, lunges, recoils and flinches layered on the group.
    this.poses = makePoses(livePoses); this.poseT = 0;
    this.poseOut = { ally: makeOut(), foe: makeOut() };
    this.baseScale = { ally: g.companion.built.group.scale.x, foe: foeScale };
    this.face = { ally: g.companion.built.group.rotation.y, foe: creature.group.rotation.y };
    const tall = (b, sc) => creatureExtent(b) * (b.spec?.scale || 1) * sc;
    this.poses.size('ally', tall(g.companion.built, this.baseScale.ally)); this.poses.size('foe', tall(creature.built, foeScale));
    g.player.noJump = true;
    this.autoFollow = g.player.cam.autoFollow;
    this.camSaved = { distance: g.player.cam.distance, pitch: g.player.cam.pitch };
    this.sprintAt = null;
    const key = (action) => ((g.input.bindings[action] ?? [])[0] ?? '').replace(/^Key|^Digit/, '').replace('ShiftLeft', 'Shift');
    this.el.querySelector('.lv-acts').innerHTML = [['roll', 'sprint'], ['seal', 'seal'], ['recall', 'party'], ['surge', 'surge']]
      .map(([k, b]) => `<span data-a="${k}"><kbd>${key(b)}</kbd>${H.actions[k]}<b></b></span>`).join('');
    g.player.cam.autoFollow = false;
    // Meadow grass is knee-high on a Lv 5 creature: trodden down round the fight, as the turn arena does.
    g.grass.setClearing(this.fight.centre.x, this.fight.centre.z, live.grassClear.radius, live.grassClear.height);
    g.companion.built.group.visible = true;
    const v = this.fight.view();
    this.el.querySelector('.lv-ally b').textContent = `${v.ally.name} Lv ${live.allyLevel}`;
    this.el.querySelector('.lv-foe b').textContent = `${v.foe.name} Lv ${live.foeLevel}`;
    this.over.querySelector('b').textContent = `${v.foe.name} Lv ${live.foeLevel}`;
    this.stop = 0;
    this.el.querySelector('.lv-moves').innerHTML = v.moves.map((m, i) => `<div class="lv-move" data-i="${i}"><kbd>${i + 1}</kbd>${m.name}<div class="cd"></div></div>`).join('');
    this.msg(fill(H.start, { foe: v.foe.name, ally: v.ally.name }));
    this.el.hidden = false;
    this.active = true;
    this.sfx('whoosh');
  }

  exit() {
    const g = this.game;
    const c = this.creature;
    const result = this.fight.over ?? 'fled';
    c.group.scale.setScalar(1);
    for (const grp of [c.group, g.companion.built.group]) { grp.rotation.x = 0; grp.rotation.z = 0; }
    g.companion.built.group.scale.setScalar(this.baseScale?.ally ?? 1);
    if (result === 'win' || result === 'sealed') g.wild.remove(c);
    else { c.engaged = false; c.cooldown = beh.engageCooldown; c.aware = false; c.noticed = 0; c.set('wander'); }
    // A held faint (or a half-blended hit) would stay on the companion's animator: rebuild it, as the turn battle's exit does.
    g.companion.setSpecies(g.party[0].speciesId);
    g.player.noJump = false;
    g.player.dash = null; g.player.pose = null; g.player.frozen = false;
    if (this.camSaved) { g.player.cam.distance = this.camSaved.distance; g.player.cam.pitch = this.camSaved.pitch; }
    g.player.cam.autoFollow = this.autoFollow;
    g.grass.setClearing(0, 0, 0);
    this.vfx.ring.visible = false;
    this.zoneFx.hide();
    this.help.exit();
    this.over.hidden = true;
    this.el.hidden = true;
    this.active = false;
  }

  radius(built, scale) { return Math.max(live.bodyRadius * live.body.minShare, creatureExtent(built) * (built.spec?.scale || 1) * scale * live.body.fromExtent); }

  msg(text) { this.el.querySelector('.lv-msg').textContent = text; }

  sfx(name, o) { this.game.sfx?.play(name, o); }

  update(dt) {
    const g = this.game;
    const F = this.fight;
    const realDt = dt;
    // Hit-stop: the whole fight runs slow for a moment after a hit, the apprentice too - the core reads
    // his speed from how far he moved per fight second, so a full-speed step in a slowed fight read as a leap.
    const scale = this.stop > 0 ? live.feel.stopScale : 1;
    this.stop = Math.max(0, this.stop - dt);
    g.player.update(dt * scale);
    dt *= scale;
    if (this.endIn !== null) {
      this.endIn -= dt;
      this.poseT += dt;
      this.stage(dt);
      if (this.endIn <= 0) g.modes.set('explore');
      return;
    }
    const inp = g.input;
    let command = null;
    for (let i = 0; i < 4; i += 1) if (inp.pressed(`move${i + 1}`)) command = i;
    // Space (or pad A) only: Mouse0 is also bound to resonate, and a click to grab the mouse would burn the parry.
    const at = inp.pressedAt(live.parryAction);
    // The press's own event time, on the fight's clock: frame rate never moves the parry window.
    const parryAt = at === null ? null : F.time + dt - (Math.max(0, performance.now() - at) / 1000) * scale;
    const p = g.player.position;
    const surge = this.autoSurge?.(F) ?? (inp.pressed('surge') ? F.time : null);
    // Apprentice actions (live-controls.json): a TAP of sprint rolls (held, it stays a sprint), Pad7 rolls
    // on press; Q throws a Seal Card, R recalls. Press times on the fight clock, as the parry.
    const now = performance.now();
    const onClock = (ms) => F.time + dt - (Math.max(0, now - ms) / 1000) * scale;
    let roll = null;
    if (inp.pressed('sprint')) this.sprintAt = inp.pressedAt('sprint');
    if (inp.released('sprint')) { if (this.sprintAt !== null && now - this.sprintAt < liveControls.roll.tapMax * 1000) roll = F.time + dt; this.sprintAt = null; }
    if (inp.pressed('roll')) roll = onClock(inp.pressedAt('roll'));
    let rollDir = null;
    if (roll !== null) { const ax = inp.moveAxis(); if (ax.x || ax.y) { const cam = g.player.cam; const w = cam.groundForward().multiplyScalar(ax.y).add(cam.groundRight().multiplyScalar(ax.x)); rollDir = { x: w.x, z: w.z }; } }
    const seal = inp.pressed('seal') ? onClock(inp.pressedAt('seal')) : null;
    const recall = inp.pressed('party');
    const events = F.step(dt, { apprentice: this.autoApprentice?.(F) ?? { x: p.x, z: p.z }, command: this.autoCommand?.(F) ?? command, parryAt: this.autoParry?.(F) ?? parryAt, surge, roll: this.autoRoll?.(F) ?? roll, rollDir, seal: this.autoSeal?.(F) ?? seal, recall });
    // The roll moves HIM (the core only says where); a knockdown holds him down.
    const R = F.app.roll;
    // A speed, not a step: player.update already runs on the slowed dt during a hit-stop.
    const rs = R ? R.distance / (R.until - R.start) : 0;
    g.player.dash = R ? { x: R.dir.x * rs, z: R.dir.z * rs } : null;
    const down = F.app.downUntil > F.time;
    g.player.frozen = down;
    g.player.pose = R ? live.apprentice.roll : down ? live.apprentice.down : null;
    this.poseT += dt;
    for (const e of events) { this.poses.event('ally', e, this.poseT); this.poses.event('foe', e, this.poseT); this.present(e); }
    const hv = F.view();
    for (const e of events) this.help.event(e, hv);
    this.help.update(realDt, hv);
    this.frame(dt / scale);
    this.stage(dt);
  }

  /**
   * The camera, unless the player turned it in the last few seconds, eases round to sit off the
   * line from the apprentice to the foe, so the two creatures and the ring are not all behind him.
   */
  frame(dt) {
    const g = this.game;
    const cam = g.player.cam;
    const F = this.fight;
    const p = g.player.position;
    // framing.js scores yaws so your creature and the foe stay clear of him and every zone stays on
    // screen; the mouse (or wheel) wins for live-camera.json `after` s.
    const out = framing({ apprentice: { x: p.x, z: p.z }, ally: { ...F.ally.at, rad: F.ally.rad }, foe: { ...F.foe.at, rad: F.foe.rad }, zones: F.view().zones,
      cam: { yaw: cam.yaw, pitch: cam.pitch, distance: cam.distance }, lookAgo: (performance.now() - (cam.lastLook ?? -Infinity)) / 1000, reduced: !!g.settings?.reducedMotion,
      view: { fov: g.gfx.camera.fov, aspect: g.gfx.camera.aspect, shoulderHeight: camCfg.shoulderHeight } }, liveCamera, dt);
    if (!out) return;
    cam.yaw = out.yaw; cam.pitch = out.pitch; cam.distance = out.distance;
  }

  /** One fight event as sound, clip, effect and text. */
  present(e) {
    const F = this.fight;
    this.log.push(e.type);
    const side = (s) => (s === 'ally' ? this.game.companion : this.creature);
    const v = { foe: F.foe.name, ally: F.ally.name };
    if (e.type === 'command') this.sfx('confirm');
    else if (e.type === 'cooling') this.msg(fill(H.cooling, { move: e.name }));
    else if (e.type === 'windup' && e.side === 'ally') this.attack('ally', e.impactIn);
    else if (e.type === 'windup' && e.side === 'foe') { this.attack('foe', e.impactIn); this.msg(`${F.foe.name} readies ${e.name}!`); this.sfx('countTick'); }
    else if (e.type === 'lock' && e.side === 'foe') this.sfx('countGo');
    else if (e.type === 'launch') this.sfx('whoosh');
    else if (e.type === 'bark') { this.msg(fill(H.bark, v)); this.sfx('countTick'); this.clip('ally', 'attack'); }
    else if (e.type === 'enrage') { this.msg(fill(H.enrage, v)); this.sfx('strong'); }
    else if (e.type === 'guard') { this.msg(fill(H.guard, v)); this.sfx('guard'); }
    else if (e.type === 'flee') this.msg(fill(H.flee, v));
    else if (e.type === 'read') this.msg(fill(H.read, v));
    else if (e.type === 'resonance') { this.parryText(H.resonance[e.grade] ?? ''); this.sfx(e.grade === 'perfect' ? 'guardPerfect' : 'tick'); }
    else if (e.type === 'bond' && e.full && e.why !== 'refund') { this.msg(fill(H.bondFull, v)); this.sfx('bondFull'); }
    else if (e.type === 'surge') { this.msg(fill(H.surge, { ...v, move: e.name })); this.sfx('crit'); this.vfx.burst(this.game.companion.built.group.position.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), e.moveType, live.anim.supportBurst); }
    else if (e.type === 'surge-empty') this.msg(H.surgeEmpty);
    else if (e.type === 'chain') this.parryText(fill(H.chain, { n: e.n }));
    else if (e.type === 'knockdown') { this.msg(H.knockdown); this.sfx('hit'); }
    else if (e.type === 'fizzle') this.msg(fill(H.fizzle, v));
    else if (e.type === 'roll') this.sfx('whoosh');
    else if (e.type === 'evaded') this.parryText(H.roll);
    else if (e.type === 'refused') this.msg(fill(H.refused[e.reason] ?? '', { action: H.actions[e.action] ?? e.action }));
    else if (e.type === 'recall') { this.msg(fill(H.recall, v)); this.sfx('back'); }
    else if (e.type === 'seal') {
      this.sfx('throw');
      this.vfx.burst(this.creature.group.position.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), 'origin', live.anim.supportBurst);
      if (e.caught) this.sfx('sealed');
      else if (e.tooStrong) { this.parryText(H.sealThrow); this.msg(fill(H.sealStrong, { ...v, below: Math.round(100 * e.below) })); setTimeout(() => this.sfx('break'), live.seal.breakDelay * 1000); }
      else { this.parryText(H.sealThrow); this.msg(fill(H.sealMiss, { ...v, chance: Math.round(100 * e.chance) })); setTimeout(() => this.sfx('break'), live.seal.breakDelay * 1000); }
    }
    else if (e.type === 'parry-press') this.sfx(e.early ? 'early' : 'tick');
    else if (e.type === 'hit') {
      const to = e.side === 'ally' ? 'foe' : 'ally';
      const target = side(to).built.group.position;
      const from = side(e.side).built.group.position;
      const mv = roster.move(e.id);
      this.vfx.signature(target.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), target, mv.type, from, e.crit ? live.anim.critStrength : 1);
      this.clip(to, 'hit');
      this.floater(to, e.amount, to === 'ally' ? 'g-brace' : e.crit ? 'g-perfect' : '', e.grade === 'perfect' ? 'Parried' : e.grade === 'resonant' ? 'Guarded' : e.bonus ? 'Resonance' : e.crit ? 'Critical' : e.multiplier > 1 ? 'Super effective' : e.multiplier < 1 ? 'Resisted' : '');
      this.stop = Math.max(this.stop, to === 'ally' ? live.feel.hitStop.taken : e.crit ? live.feel.hitStop.crit : live.feel.hitStop.plain);
      if (e.grade === 'perfect') { this.sfx('guardPerfect'); this.parryText('PERFECT PARRY'); }
      else if (e.grade === 'resonant') { this.sfx('guard'); this.parryText('Parried'); }
      else this.sfx(e.crit ? 'crit' : e.multiplier > 1 ? 'strong' : e.multiplier < 1 ? 'weak' : 'hit');
    } else if (e.type === 'counter') { this.clip('foe', 'hit'); this.floater('foe', e.amount, 'g-perfect', 'Counter'); this.stop = Math.max(this.stop, live.feel.hitStop.counter); this.vfx.flashAt(this.creature.group.position.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), live.ringColors.window, live.anim.counterFlash); }
    else if (e.type === 'dodged') this.parryText('Out of reach');
    else if (e.type === 'leap') this.sfx('whoosh');
    else if (e.type === 'miss') this.msg(`${F.ally.name} could not reach.`);
    else if (e.type === 'support') { this.sfx('status'); this.vfx.burst(this.game.companion.built.group.position.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), 'neutral', live.anim.supportBurst); }
    else if (e.type === 'stagger') this.msg(`${F.foe.name} reels - strike now!`);
    else if (e.type === 'whiff') { this.parryText(H.whiff); this.sfx('weak'); }
    else if (e.type === 'exposed') this.msg(fill(H.exposed, v));
    else if (e.type === 'dash' || e.type === 'hop') this.sfx('whoosh');
    else if (e.type === 'end') {
      this.msg(fill(H[e.result] ?? H.fled, v));
      this.sfx(e.result === 'win' || e.result === 'sealed' ? 'win' : e.result === 'lose' ? 'lose' : 'flee');
      if (e.result === 'win') this.clip('foe', 'faint', true);
      if (e.result === 'lose') this.clip('ally', 'faint', true);
      this.zoneFx.hide();
      this.endIn = live.endHold;
    }
  }

  /** A damage number rising from a fighter's head (the turn battle's .bt-float look). */
  floater(side, amount, cls, tag) {
    const p = this.screen(this.head(side, live.feel.floatUp));
    if (!p) return;
    const el = document.createElement('div');
    el.className = `bt-float ${cls}`;
    el.innerHTML = `${amount}${tag ? `<small>${tag}</small>` : ''}`;
    el.style.left = `${p.x.toFixed(0)}px`;
    el.style.top = `${p.y.toFixed(0)}px`;
    el.addEventListener('animationend', () => el.remove());
    document.getElementById('ui').appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }

  /** A point above a fighter's head. */
  head(side, up) {
    const who = side === 'ally' ? this.game.companion.built : this.creature.built;
    const grp = who.group;
    return grp.position.clone().add(new THREE.Vector3(0, creatureExtent(who) * (who.spec?.scale || 1) * grp.scale.x + up, 0));
  }

  /** World to screen pixels, or null behind the camera / off screen. */
  screen(world) {
    const v = world.clone().project(this.game.gfx.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  parryText(t) {
    const el = this.el.querySelector('.lv-parry');
    el.textContent = t;
    clearTimeout(this.parryTimer);
    this.parryTimer = setTimeout(() => { el.textContent = ''; }, 900);
  }

  /** The attack clip, started so its swing lands on the impact. */
  attack(side, impactIn) { this.anims[side] = { clip: 'attack', at: Math.max(0, impactIn - live.attackLead) }; }

  clip(side, name, hold = false) {
    const who = side === 'ally' ? this.game.companion : this.creature;
    if (who.anim.has(name)) who.anim.play(name, { force: true, hold });
  }

  /** Places both fighters from the fight state, picks walk/run/idle from their real speed, draws the ring and the HUD. */
  stage(dt) {
    const g = this.game;
    const F = this.fight;
    for (const side of ['ally', 'foe']) {
      const who = side === 'ally' ? g.companion : this.creature;
      const s = F[side];
      const other = F[side === 'ally' ? 'foe' : 'ally'].at;
      const speed = Math.hypot(s.at.x - this.prev[side].x, s.at.z - this.prev[side].z) / Math.max(dt, 1e-4);
      this.prev[side] = { ...s.at };
      const grp = who.built.group;
      // Facing: the way it runs, else the other fighter.
      const want = speed > live.anim.faceMove ? Math.atan2(s.at.x - (grp.userData.lx ?? s.at.x), s.at.z - (grp.userData.lz ?? s.at.z)) : Math.atan2(other.x - s.at.x, other.z - s.at.z);
      grp.userData.lx = s.at.x; grp.userData.lz = s.at.z;
      let d = ((want - this.face[side] + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (d < -Math.PI) d += Math.PI * 2;
      this.face[side] += d * Math.min(1, dt * live.anim.turnRate);
      const f = this.face[side];
      who.facing = f;
      // The pose is an offset on top of where the core put it, so it never moves the fight itself.
      const P = this.poses.sample(side, this.poseT, this.poseOut[side]);
      grp.position.set(s.at.x + Math.sin(f) * P.fwd - Math.cos(f) * P.side, g.field.heightAt(s.at.x, s.at.z) + P.lift, s.at.z + Math.cos(f) * P.fwd + Math.sin(f) * P.side);
      grp.rotation.order = 'YXZ'; grp.rotation.set(P.pitch, f + P.yaw, P.roll);
      const b = this.baseScale[side]; grp.scale.set(b * P.stretch, b * P.squash, b * P.stretch);
      const a = this.anims[side];
      if (a) { a.at -= dt; if (a.at <= 0) { this.clip(side, a.clip); this.anims[side] = null; } }
      // set() waits for a one-shot (attack, hit) to finish before it changes the loop.
      if (!this.fight.over) {
        const A = live.anim;
        if (speed > A.runFrom && who.anim.has('run')) who.anim.set('run', { speed: Math.max(A.runMin, speed / A.runPace) });
        else if (speed > A.walkFrom) who.anim.set('walk', { speed: Math.max(A.walkMin, speed / A.walkPace) });
        else who.anim.set('idle');
      }
      who.anim.update(dt);
      who.built.secondary?.(F.time, speed);
    }
    // Every live zone on the ground (liveFx.js). A foe zone on your creature: dim while it follows,
    // bright once locked (time to step out), gold inside the parry window. Your creature's own: its type colour.
    const v = F.view();
    if (!F.over) this.zoneFx.update(v.zones, (z) => z.owner !== 'foe' ? stage.typeColors[z.type] ?? live.ringColors.tracking
      : z.parryable && -z.left >= live.parry.resonant[0] ? live.ringColors.window : z.locked ? live.ringColors.closing : live.ringColors.tracking);
    this.vfx.update(dt, dt);
    // The trodden clearing follows the fight's midpoint (one uniform: free).
    const mx = (F.ally.at.x + F.foe.at.x) / 2, mz = (F.ally.at.z + F.foe.at.z) / 2;
    if (Math.hypot(mx - (this.clear?.x ?? 1e9), mz - (this.clear?.z ?? 1e9)) > live.grassClear.follow) { this.clear = { x: mx, z: mz }; g.grass.setClearing(mx, mz, live.grassClear.radius, live.grassClear.height); }
    // HUD.
    this.el.querySelector('.lv-ally i').style.width = `${(100 * v.ally.hp) / v.ally.maxHp}%`;
    this.el.querySelector('.lv-foe i').style.width = `${(100 * v.foe.hp) / v.foe.maxHp}%`;
    const bond = this.el.querySelector('.lv-bond');
    bond.classList.toggle('full', v.bond >= v.bondMax);
    bond.querySelector('i').style.width = `${(100 * v.bond) / v.bondMax}%`;
    const oh = F.over ? null : this.screen(this.head('foe', live.feel.overHead));
    this.over.hidden = !oh;
    if (oh) { this.over.style.left = `${oh.x.toFixed(0)}px`; this.over.style.top = `${oh.y.toFixed(0)}px`; this.over.querySelector('i').style.width = `${(100 * v.foe.hp) / v.foe.maxHp}%`; }
    const C = v.controls;
    if (C) for (const el of this.el.querySelectorAll('.lv-acts span')) {
      const a = el.dataset.a;
      const c = a === 'surge' ? null : C[a];
      const cool = a === 'surge' ? v.bond < v.bondMax : C.down || (c && c.cool > 0);
      el.className = cool ? 'cool' : a === 'surge' || (a === 'seal' && c && c.chance >= live.seal.highlight) ? 'ready' : '';
      el.querySelector('b').textContent = a === 'seal' && c ? ` ${Math.round(100 * c.chance)}%` : '';
    }
    v.moves.forEach((m, i) => {
      const el = this.el.querySelector(`.lv-move[data-i="${i}"]`);
      el.className = `lv-move${m.cool > 0 ? ' cool' : ''}${m.acting ? ' act' : ''}${m.queued ? ' q' : ''}`;
      el.querySelector('.cd').style.width = `${m.cool > 0 ? (100 * m.cool) / m.of : 0}%`;
    });
  }
}

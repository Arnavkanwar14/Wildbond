// The real-time command fight TRIAL, staged in the world with no cut: the follow camera stays
// yours, the apprentice walks, the companion and the wild creature are the fighters. The rules are
// src/battle/live.js; tuning and text are data/live.json. Opt-in with ?live (see main.js); the
// turn-based battle stays the game's fight. Fights stand-in creatures: nothing is written to the
// party, the save, XP or bond.
import * as THREE from 'three/webgpu';
import live from '../../data/live.json';
import liveFoes from '../../data/live-foes.json';
import liveMoves from '../../data/live-moves.json';
import liveControls from '../../data/live-controls.json';
import beh from '../../data/behaviour.json';
import { LiveFight } from './live.js';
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
    this.el.innerHTML = `<div class="lv-parry"></div><div class="lv-bars"><div class="lv-bar lv-ally"><b></b><div class="lv-hp"><i></i></div></div><div class="lv-bar lv-foe"><b></b><div class="lv-hp"><i></i></div></div></div><div class="lv-moves"></div><div class="lv-msg"></div>`;
    document.getElementById('ui').appendChild(this.el);
    this.log = [];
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
    g.player.noJump = true;
    this.autoFollow = g.player.cam.autoFollow;
    g.player.cam.autoFollow = false;
    // Meadow grass is knee-high on a Lv 5 creature: trodden down round the fight, as the turn arena does.
    g.grass.setClearing(this.fight.centre.x, this.fight.centre.z, live.grassClear.radius, live.grassClear.height);
    g.companion.built.group.visible = true;
    const v = this.fight.view();
    this.el.querySelector('.lv-ally b').textContent = `${v.ally.name} Lv ${live.allyLevel}`;
    this.el.querySelector('.lv-foe b').textContent = `${v.foe.name} Lv ${live.foeLevel}`;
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
    if (result === 'win') g.wild.remove(c);
    else { c.engaged = false; c.cooldown = beh.engageCooldown; c.aware = false; c.noticed = 0; c.set('wander'); }
    // A held faint (or a half-blended hit) would stay on the companion's animator: rebuild it, as the turn battle's exit does.
    g.companion.setSpecies(g.party[0].speciesId);
    g.player.noJump = false;
    g.player.cam.autoFollow = this.autoFollow;
    g.grass.setClearing(0, 0, 0);
    this.vfx.ring.visible = false;
    this.el.hidden = true;
    this.active = false;
  }

  radius(built, scale) { return Math.max(live.bodyRadius * live.body.minShare, creatureExtent(built) * (built.spec?.scale || 1) * scale * live.body.fromExtent); }

  msg(text) { this.el.querySelector('.lv-msg').textContent = text; }

  sfx(name, o) { this.game.sfx?.play(name, o); }

  update(dt) {
    const g = this.game;
    const F = this.fight;
    g.player.update(dt);
    if (this.endIn !== null) {
      this.endIn -= dt;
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
    const parryAt = at === null ? null : F.time + dt - Math.max(0, performance.now() - at) / 1000;
    const p = g.player.position;
    const events = F.step(dt, { apprentice: { x: p.x, z: p.z }, command: this.autoCommand?.(F) ?? command, parryAt: this.autoParry?.(F) ?? parryAt });
    for (const e of events) this.present(e);
    this.frame(dt);
    this.stage(dt);
  }

  /**
   * The camera, unless the player turned it in the last few seconds, eases round to sit off the
   * line from the apprentice to the foe, so the two creatures and the ring are not all behind him.
   */
  frame(dt) {
    const cam = this.game.player.cam;
    const C = live.camera;
    if (performance.now() - (cam.lastLook ?? 0) < C.after * 1000) return;
    const p = this.game.player.position;
    const f = this.fight.foe.at;
    const want = Math.atan2(f.x - p.x, f.z - p.z) + Math.PI + (C.yawOffset * Math.PI) / 180;
    let d = ((want - cam.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (d < -Math.PI) d += Math.PI * 2;
    cam.yaw += d * (1 - Math.exp(-C.rate * dt));
  }

  /** One fight event as sound, clip, effect and text. */
  present(e) {
    const F = this.fight;
    this.log.push(e.type);
    const side = (s) => (s === 'ally' ? this.game.companion : this.creature);
    if (e.type === 'command') this.sfx('confirm');
    else if (e.type === 'cooling') this.msg(fill(H.cooling, { move: e.name }));
    else if (e.type === 'windup' && e.side === 'ally') this.attack('ally', e.impactIn);
    else if (e.type === 'windup' && e.side === 'foe') { this.attack('foe', e.impactIn); this.msg(`${F.foe.name} readies ${e.name}!`); this.sfx('countTick'); }
    else if (e.type === 'lock') this.sfx('countGo');
    else if (e.type === 'parry-press') this.sfx(e.early ? 'early' : 'tick');
    else if (e.type === 'hit') {
      const to = e.side === 'ally' ? 'foe' : 'ally';
      const target = side(to).built.group.position;
      const from = side(e.side).built.group.position;
      const mv = roster.move(e.id);
      this.vfx.signature(target.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), target, mv.type, from, e.crit ? live.anim.critStrength : 1);
      this.clip(to, 'hit');
      if (e.grade === 'perfect') { this.sfx('guardPerfect'); this.parryText('PERFECT PARRY'); }
      else if (e.grade === 'resonant') { this.sfx('guard'); this.parryText('Parried'); }
      else this.sfx(e.crit ? 'crit' : e.multiplier > 1 ? 'strong' : e.multiplier < 1 ? 'weak' : 'hit');
    } else if (e.type === 'counter') { this.clip('foe', 'hit'); this.vfx.flashAt(this.creature.group.position.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), live.ringColors.window, live.anim.counterFlash); }
    else if (e.type === 'dodged') this.parryText('Out of reach');
    else if (e.type === 'leap') this.sfx('whoosh');
    else if (e.type === 'miss') this.msg(`${F.ally.name} could not reach.`);
    else if (e.type === 'support') { this.sfx('status'); this.vfx.burst(this.game.companion.built.group.position.clone().add(new THREE.Vector3(0, live.anim.fxHeight, 0)), 'neutral', live.anim.supportBurst); }
    else if (e.type === 'stagger') this.msg(`${F.foe.name} reels - strike now!`);
    else if (e.type === 'end') {
      const v = { foe: F.foe.name, ally: F.ally.name };
      this.msg(fill(H[e.result], v));
      this.sfx(e.result === 'win' ? 'win' : e.result === 'lose' ? 'lose' : 'flee');
      if (e.result === 'win') this.clip('foe', 'faint', true);
      if (e.result === 'lose') this.clip('ally', 'faint', true);
      this.vfx.ring.visible = false;
      this.endIn = live.endHold;
    }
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
      grp.position.set(s.at.x, g.field.heightAt(s.at.x, s.at.z), s.at.z);
      // Facing: the way it runs, else the other fighter.
      const want = speed > live.anim.faceMove ? Math.atan2(s.at.x - (grp.userData.lx ?? s.at.x), s.at.z - (grp.userData.lz ?? s.at.z)) : Math.atan2(other.x - s.at.x, other.z - s.at.z);
      grp.userData.lx = s.at.x; grp.userData.lz = s.at.z;
      let d = ((want - grp.rotation.y + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (d < -Math.PI) d += Math.PI * 2;
      grp.rotation.y += d * Math.min(1, dt * live.anim.turnRate);
      who.facing = grp.rotation.y;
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
    // The foe's ring: shrinks from `ringStart` x its radius to its radius at the impact, gold
    // inside the parry window.
    const v = F.view();
    const ring = this.vfx.ring;
    if (v.ring && !F.over) {
      this.vfx.ringT = -1;
      const k = Math.max(0, v.ring.left / v.ring.of);
      ring.visible = true;
      ring.position.set(v.ring.x, g.field.heightAt(v.ring.x, v.ring.z) + live.anim.ringLift, v.ring.z);
      // The band is drawn at ringBand of the mesh's half-size: at the impact its drawn edge IS the hit radius.
      ring.scale.setScalar((v.ring.r * (1 + (live.ringStart - 1) * k)) / live.ringBand);
      // Following the creature: dim. Locked: bright, time to walk out. Parry window: gold.
      const inWindow = -v.ring.left >= live.parry.resonant[0];
      this.vfx.ringColor.value.set(inWindow ? live.ringColors.window : v.ring.locked ? live.ringColors.closing : live.ringColors.tracking);
      this.vfx.ringLevel.value = v.ring.locked ? live.ringLevel : live.ringLevel * live.trackingLevel;
    } else if (this.vfx.ringT < 0) ring.visible = false;
    this.vfx.update(dt, dt);
    // The trodden clearing follows the fight's midpoint (one uniform: free).
    const mx = (F.ally.at.x + F.foe.at.x) / 2, mz = (F.ally.at.z + F.foe.at.z) / 2;
    if (Math.hypot(mx - (this.clear?.x ?? 1e9), mz - (this.clear?.z ?? 1e9)) > live.grassClear.follow) { this.clear = { x: mx, z: mz }; g.grass.setClearing(mx, mz, live.grassClear.radius, live.grassClear.height); }
    // HUD.
    this.el.querySelector('.lv-ally i').style.width = `${(100 * v.ally.hp) / v.ally.maxHp}%`;
    this.el.querySelector('.lv-foe i').style.width = `${(100 * v.foe.hp) / v.foe.maxHp}%`;
    v.moves.forEach((m, i) => {
      const el = this.el.querySelector(`.lv-move[data-i="${i}"]`);
      el.className = `lv-move${m.cool > 0 ? ' cool' : ''}${m.acting ? ' act' : ''}${m.queued ? ' q' : ''}`;
      el.querySelector('.cd').style.width = `${m.cool > 0 ? (100 * m.cool) / m.of : 0}%`;
    });
  }
}

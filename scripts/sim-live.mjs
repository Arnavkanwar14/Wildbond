// Plays the real-time fight (src/battle/live.js) in Node with scripted players, to balance it before
// anyone plays it: does skill matter, does cheese fail, how long is a fight, what does each part of
// the kit (Resonance, Surge, roll, Seal Card, recall) add?
//
//   node scripts/sim-live.mjs                     FIGHTS=400 per row, SEED=7, FPS=60, FOE=bramblehog, all brains
//   FPS=60,30,20 node scripts/sim-live.mjs        one table per frame rate; the Problems list judges 30 fps
//   BRAIN=basic,territorial  STARTER=tuskit  BOTS=human,human0  FOE=cycle (the live.json spawnCycle species)
//   OVERRIDE=<file.json>  { "live.foeAi.damage": 9, "foes.brawler.attacks.jab.mult": 0.7 } patches the
//                         data in memory (keys: live, foes, moves, controls) - for trying numbers, and for
//                         backing live-foes.json proposals with a table, without saving any data file.
//   DETAIL=1  also prints the human bot's answers per foe attack; WORKERS=n (default cores - 4)
//
// FRAME MODEL (as src/battle/liveMode.js plays it): the fight steps once per rendered frame with
// dt = 1/FPS. Each frame the bot looks at what the last frame showed, may schedule key events, then
// every key event that happened before the frame's end is delivered: a press reaches the fight with
// its OWN event time (liveMode's parryAt), so frame rate never moves a parry window, but a press
// that arrives after its zone resolved is lost. Movement is not a press: the apprentice's velocity
// ramps toward walkSpeed at physics.json acceleration once per frame (player.js), so the core's
// "walking" test trips 2-5 frames after the key - the ~0.1 s the in-game step probe measured
// emerges from the model instead of a constant. A Shift-tap roll fires on the key's RELEASE (as
// liveMode does) and moves him one frame later; the sim moves him along F.app.roll itself.
//
// What a bot reads: F.threat(), F.view(), the step's events, and what is on screen (positions of the
// three bodies, F.app.roll, whether the creature is mid-move). Never the brain's own state (F.foe.ai).
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { Worker, isMainThread, parentPort } from 'worker_threads';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';
import { contains } from '../src/battle/live/zones.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const D = { live: J('live.json'), foes: J('live-foes.json'), moves: J('live-moves.json'), controls: J('live-controls.json') };
const OVERRIDE = process.env.OVERRIDE ? JSON.parse(fs.readFileSync(process.env.OVERRIDE, 'utf8')) : {};
for (const [path, v] of Object.entries(OVERRIDE)) {
  if (path.startsWith('_')) continue;
  const k = path.split('.');
  let t = D;
  for (const key of k.slice(0, -1)) t = t[key] ??= {};
  t[k[k.length - 1]] = v;
}
const live = D.live;
const mods = { foes: D.foes, moves: D.moves, controls: D.controls };
const MOVE = J('physics.json').character; // walkSpeed, acceleration: how the apprentice gets going
const FIGHTS = +(process.env.FIGHTS ?? 400);
const SEED = +(process.env.SEED ?? 7);
const MAX_T = 240;
const STARTERS = (process.env.STARTER ?? 'cinderlet,tuskit,zephling').split(',');
const ALL_BRAINS = ['basic', 'territorial', 'skittish', 'docile'];
const BRAINS = (process.env.BRAIN ?? ALL_BRAINS.join(',')).split(',');
const FPS_LIST = (process.env.FPS ?? '60').split(',').map(Number);
// FOE=<species> fights that species with every brain (default live.foe, the species live.json's
// per-starter knobs were set on); FOE=cycle fights each brain's own spawnCycle species.
const FOE = process.env.FOE ?? live.foe;
const foeFor = (brain) => (FOE !== 'cycle' ? FOE : brain === 'basic' ? live.foe : live.spawnCycle.find((s) => s.temperament === brain)?.species ?? live.foe);

// ---- Bot-behaviour constants (how people play, not game tuning) ----
// Key and OS latency on top of the modelled frame and acceleration delays.
const INPUT_LAG = +(process.env.INPUT_LAG ?? 0.02);
// A frame is on screen one frame after the state it shows: reactions start one frame after a change.
const DISPLAY_FRAMES = 1;
// A Shift tap is held this long (uniform) before the release that fires the roll.
const TAP = [0.07, 0.14];
// Between threats a bot walks back toward where it started once it has drifted this far (rolls and
// dodges drift him toward the 20 m leash), and stops within HOME_NEAR.
const HOME_FAR = 2.5, HOME_NEAR = 1;
// Every bot press lands up to one frame late on top of its aim: the closing ring it times against
// is a frame old.
const unit = (x, z) => { const l = Math.hypot(x, z); return l > 1e-6 ? { x: x / l, z: z / l } : null; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/**
 * Bot profiles. Defensive answers to a foe zone on your creature, chosen once per zone `sight` s
 * after it is seen: parry (Space at impact + parryAim + error), dodge (step `lock` s after the lock is
 * seen; unparryable zones are dodged by a roll `roll` of the time), else take it (recall to guard
 * `recall` of the time, if the creature is not mid-hit). lock = [mean, spread] (uniform for human,
 * as the play-test bot; gauss sd for the others). smart: share of dodges aimed by the zone's shape
 * (across a lane or a cone, out of a slam); the rest step to a random side of the line to the foe.
 * res: Resonance on its own landings, p per move, aim and sd in s. surge: s after Bond fills.
 * seal: throws a Seal Card when ready while the foe's HP share is under `below`.
 * The '0' variants (human0, average0) are the same bot, same seeds, that never presses for Resonance.
 */
const PROFILES = {
  none: {},
  walkaway: { walkaway: true },
  mash: { attack: 'mash' },
  strafe: { attack: 'mash', strafe: true },
  rollspam: { attack: 'mash', rollspam: true },
  parryspam: { attack: 'mash', parryspam: 0.15 },
  sealspam: { attack: 'mash', sealspam: true },
  // The play-test pace (scripts/checks/live-playtest.mjs): 45% walk / 40% parry / 15% ignore, a
  // random ready move every 0.6 s unless a zone closes within 0.9 s.
  human: { attack: 'random', think: 0.6, sight: 0.35, parry: 0.4, dodge: 0.45, parryErr: 'uniform', err: 0.09, parryAim: -0.05, lock: [0.33, 0.26], smart: 0.6, roll: 0.5, recall: 0.3, res: { p: 0.5, aim: -0.02, sd: 0.07 }, surge: 0.5, seal: { below: 0.25 } },
  average: { attack: 'strong', support: 0.5, think: 0.6, sight: 0.35, parry: 0.35, dodge: 0.45, parryErr: 'gauss', err: 0.09, parryAim: -0.05, lock: [0.3, 0.1], smart: 0.75, roll: 0.3, recall: 0.5, res: { p: 0.35, aim: -0.02, sd: 0.09 }, surge: 0.8, seal: { below: 0.2 } },
  expert: { attack: 'strong', support: 1, think: 0.3, sight: 0.22, parry: 0.6, dodge: 0.38, parryErr: 'gauss', err: 0.045, parryAim: -0.04, lock: [0.2, 0.06], smart: 1, roll: 0.7, recall: 1, res: { p: 0.85, aim: -0.01, sd: 0.04 }, surge: 0.3, seal: { below: 0.3 } },
};
PROFILES.human0 = { ...PROFILES.human, noRes: true };
PROFILES.average0 = { ...PROFILES.average, noRes: true };
// BOTDEF='{"hx": {"base": "human", "parry": 0.35}}' adds bots made from a profile with some fields swapped
// (an ablation: which field makes 'average' weaker than 'human'?); name them in BOTS.
for (const [name, d] of Object.entries(JSON.parse(process.env.BOTDEF ?? '{}'))) { const { base, ...rest } = d; PROFILES[name] = { ...PROFILES[base], ...rest }; }
const CHEESE = ['mash', 'strafe', 'walkaway', 'rollspam', 'parryspam', 'sealspam'];
const ALL_BOTS = ['none', 'walkaway', 'mash', 'strafe', 'rollspam', 'parryspam', 'sealspam', 'human', 'human0', 'average', 'average0', 'expert'];
const BOTS = (process.env.BOTS ?? ALL_BOTS.join(',')).split(',');

/** Would a creature at p be inside zone z (with its pad, plus margin)? A bolt is tested along its line. */
function caught(F, z, p, margin = 0.1) {
  const pad = (z.pad === 'body' ? F.ally.rad : z.pad ?? 0) + margin;
  if (z.shape === 'bolt') return contains({ shape: 'strip', x: z.x, z: z.z, dir: z.dir, length: 30, width: 2 * z.r }, p, pad) || contains(z, p, pad);
  return contains(z, p, pad);
}

function makeBot(kind, rng, DT) {
  const P = PROFILES[kind];
  const home = { x: 0, z: 0 };
  const app = { x: 0, z: 0 };
  let vel = { x: 0, z: 0 };
  let wish = null;              // the direction key held (unit vector) or null
  const keys = [];              // scheduled key events { at, kind, ... }
  const key = (at, k, o = {}) => keys.push({ at: at + INPUT_LAG, k, ...o });
  const lagged = (at) => at + rng() * DT; // a timed press lands up to a frame late
  let plan = null;              // the answer to the current foe zone
  let homing = false;
  let nextThink = 0, cmdPending = false, nextSpam = 0, rollSide = 1;
  let surgeAt = null, sealPending = false;
  const seenWindups = new Set();
  const stats = { decisions: [] };
  const see = (F) => F.time + DISPLAY_FRAMES * DT;
  const R = mods.controls;

  function dodgeDir(F, z) {
    const a = F.ally.at, f = F.foe.at;
    const u = unit(f.x - a.x, f.z - a.z) ?? { x: 1, z: 0 };
    const side = [{ x: -u.z, z: u.x }, { x: u.z, z: -u.x }];
    if (rng() >= P.smart) return side[rng() < 0.5 ? 0 : 1];
    const c = [];
    if (z.shape === 'strip' || z.shape === 'bolt' || z.shape === 'cone') c.push({ x: Math.cos(z.dir), z: -Math.sin(z.dir) }, { x: -Math.cos(z.dir), z: Math.sin(z.dir) });
    const away = unit(a.x - z.x, a.z - z.z);
    if (away && z.shape !== 'strip' && z.shape !== 'bolt') { c.push(away); const r = Math.SQRT1_2; c.push({ x: (away.x - away.z) * r, z: (away.z + away.x) * r }, { x: (away.x + away.z) * r, z: (away.z - away.x) * r }); }
    c.push(...side);
    const L = live.ally.leapDistance;
    // Every foe zone on the creature landing with this one (a signature pattern locks several together).
    const near = F.zones.filter((q) => q.owner === 'foe' && !q.done && q.targets.includes('ally') && Math.abs(q.impact - z.impact) < 0.4);
    const clear = c.filter((d) => !near.some((q) => caught(F, q, { x: a.x + d.x * L, z: a.z + d.z * L })));
    const pool = clear.length ? clear : c;
    // Among the headings that clear it, the one that keeps him nearest home.
    return pool.reduce((b, d) => (dist({ x: app.x + d.x * 1.5, z: app.z + d.z * 1.5 }, home) < dist({ x: app.x + b.x * 1.5, z: app.z + b.z * 1.5 }, home) ? d : b));
  }

  function think(F, events) {
    const t = F.time;
    const v = F.view();
    const down = v.app.down;
    const C = v.controls;
    if (P.walkaway) { const d = unit(app.x - F.foe.at.x, app.z - F.foe.at.z); if (!wish || Math.abs(wish.x - d.x) + Math.abs(wish.z - d.z) > 0.05) key(t, 'move', { dir: d }); return; }
    if (P.strafe) { const d = unit(F.foe.at.x - app.x, F.foe.at.z - app.z); if (d) key(t, 'move', { dir: { x: -d.z, z: d.x } }); }
    // Spams.
    if (P.parryspam && t >= nextSpam) { nextSpam = t + P.parryspam; key(t, 'press', { at: t }); }
    if (P.rollspam && C?.roll && C.roll.cool <= 0 && !down && t >= nextSpam) {
      const d = unit(F.foe.at.x - app.x, F.foe.at.z - app.z) ?? { x: 1, z: 0 };
      rollSide = -rollSide;
      nextSpam = t + 0.1;
      key(t, 'roll', { dir: { x: -d.z * rollSide, z: d.x * rollSide }, pad: true });
    }
    if (P.sealspam && C?.seal && C.seal.cool <= 0 && !down && !sealPending) { sealPending = true; key(t, 'seal', { at: t }); }

    // Defence: one answer per foe zone on the creature.
    const z = F.threat();
    if (P.sight !== undefined) {
      if (z && plan?.id !== z.id) {
        if (plan?.held) key(t, 'move', { dir: null }); // a new zone: let go of the old step
        plan = { id: z.id, seenAt: see(F), decided: false };
      }
      if (z && !plan.decided && t >= plan.seenAt + P.sight) {
        plan.decided = true;
        const r = rng();
        if (r < P.parry && z.parryable) {
          const err = P.parryErr === 'uniform' ? (rng() - 0.5) * 2 * P.err : gauss(rng) * P.err;
          plan.kind = 'parry';
          plan.pressAt = z.impact + P.parryAim + err;
        } else if (r < P.parry + P.dodge || (r < P.parry && !z.parryable)) {
          plan.kind = 'dodge';
          plan.roll = !z.parryable && rng() < P.roll;
        } else { plan.kind = 'take'; plan.recall = rng() < P.recall; }
        plan.react = P.parryErr === 'uniform' ? P.lock[0] + (rng() - 0.5) * P.lock[1] : Math.max(0.1, P.lock[0] + gauss(rng) * P.lock[1]);
        if (plan.kind !== 'take') stats.decisions.push(t);
        if (homing) { homing = false; key(t, 'move', { dir: null }); }
      }
      if (z && plan.kind === 'parry' && !plan.pressed && t + DT >= plan.pressAt - 0.15) {
        // Commits the press a little ahead, from the ring it sees now.
        plan.pressed = true;
        key(Math.max(t, lagged(plan.pressAt)), 'press', { at: Math.max(t, lagged(plan.pressAt)) });
      }
      if (z && (plan.kind === 'dodge' || plan.kind === 'take') && z.locked && plan.lockSeen === undefined) {
        plan.lockSeen = see(F);
        const at = plan.lockSeen + plan.react;
        if (plan.kind === 'dodge') {
          const d = dodgeDir(F, z);
          key(at, 'move', { dir: d });
          plan.held = true;
          plan.release = Math.max(at + 0.3, z.impact + 0.1);
          if (plan.roll) key(at + TAP[0] + rng() * (TAP[1] - TAP[0]), 'roll', { dir: d });
        } else if (plan.recall) plan.recallAt = at;
      }
      if (plan?.recallAt !== undefined && t >= plan.recallAt - DT) {
        const ph = F.ally.act?.phase;
        if (C?.recall && C.recall.cool <= 0 && !down && (!ph || ph === 'approach')) key(t, 'recall');
        plan.recallAt = undefined;
      }
      if (plan?.held && t >= plan.release) { plan.held = false; key(t, 'move', { dir: null }); }
      if (!z && !plan?.held) {
        if (!homing && dist(app, home) > HOME_FAR) { homing = true; }
        if (homing) { if (dist(app, home) < HOME_NEAR) { homing = false; key(t, 'move', { dir: null }); } else key(t, 'move', { dir: unit(home.x - app.x, home.z - app.z) }); }
      }
    }

    // Resonance: Space as its own move lands (the windup event says when).
    if (P.res) for (const e of events) {
      if (e.type !== 'windup' || e.side !== 'ally' || e.style === 'support' || !e.style || seenWindups.has(e.t)) continue;
      seenWindups.add(e.t);
      const go = rng() < P.res.p, off = P.res.aim + gauss(rng) * P.res.sd;
      if (!go || P.noRes) continue;
      const at = lagged(e.t + e.impactIn + off);
      // One Space for two jobs: skip it if a parry press is due within 0.25 s.
      if (plan?.kind === 'parry' && !plan.done && Math.abs(plan.pressAt - at) < 0.25) continue;
      key(Math.max(t, at), 'press', { at: Math.max(t, at) });
    }
    // Surge as soon as Bond is full.
    if (P.surge !== undefined) {
      if (v.bond >= v.bondMax) { surgeAt ??= see(F) + P.surge; if (t >= surgeAt && !down) { key(t, 'surge'); surgeAt = see(F) + 0.5; } } else surgeAt = null;
    }
    // Seal Card at a weakened foe.
    if (P.seal && C?.seal && !sealPending && C.seal.cool <= 0 && !down && v.foe.hp / v.foe.maxHp < P.seal.below) { sealPending = true; key(see(F) + 0.25, 'seal'); }

    // Attacks.
    if (!P.attack || F.ally.act || cmdPending || down) return;
    const ready = v.moves.map((m, i) => ({ ...m, i })).filter((m) => m.cool <= 0);
    if (!ready.length) return;
    if (P.attack === 'mash') { cmdPending = true; key(t, 'cmd', { slot: ready[0].i }); return; }
    if (t < nextThink) return;
    nextThink = t + P.think;
    const busy = z && z.impact - t < 0.9 && plan?.kind !== 'parry';
    if (busy) return;
    let pick;
    if (P.attack === 'random') pick = ready[Math.floor(rng() * ready.length)];
    else {
      const power = (m) => (F.move(m.id).power || 0) * (F.move(m.id).hits || 1);
      const sup = ready.find((m) => !power(m));
      pick = sup && rng() < P.support && !F.ally.buffs.some((b) => b.until > t) ? sup : ready.filter(power).sort((p, q) => power(q) - power(p))[0];
    }
    if (pick) { cmdPending = true; stats.decisions.push(t); key(t, 'cmd', { slot: pick.i }); }
  }

  return {
    app, stats,
    /** One frame: look, schedule keys, deliver what happened before the frame's end, move him. */
    frame(F, events) {
      think(F, events);
      const end = F.time + DT;
      const input = { apprentice: null, command: null, parryAt: null, surge: null, roll: null, rollDir: null, seal: null, recall: null };
      keys.sort((p, q) => p.at - q.at);
      while (keys.length && keys[0].at <= end) {
        const e = keys.shift();
        if (e.k === 'move') wish = e.dir;
        else if (e.k === 'press') { if (input.parryAt === null) input.parryAt = Math.max(F.time, e.at); }
        else if (e.k === 'cmd') { input.command = e.slot; cmdPending = false; }
        else if (e.k === 'surge') input.surge = F.time;
        else if (e.k === 'roll') { input.roll = e.pad ? Math.max(F.time, e.at) : end; input.rollDir = e.dir; }
        else if (e.k === 'seal') { input.seal = Math.max(F.time, e.at); sealPending = false; }
        else if (e.k === 'recall') input.recall = true;
      }
      // player.js: a roll drives him at a set velocity; knocked down he is frozen; else he
      // accelerates toward the held direction.
      const Rl = F.app.roll;
      if (Rl) { const s = Rl.distance / (Rl.until - Rl.start); vel = { x: Rl.dir.x * s, z: Rl.dir.z * s }; }
      else if (F.app.downUntil > F.time) vel = { x: 0, z: 0 };
      else {
        const tx = wish ? wish.x * MOVE.walkSpeed : 0, tz = wish ? wish.z * MOVE.walkSpeed : 0;
        let dx = tx - vel.x, dz = tz - vel.z;
        const l = Math.hypot(dx, dz), max = MOVE.acceleration * DT;
        if (l > max) { dx *= max / l; dz *= max / l; }
        vel = { x: vel.x + dx, z: vel.z + dz };
      }
      app.x += vel.x * DT; app.z += vel.z * DT;
      input.apprentice = { x: app.x, z: app.z };
      return input;
    },
  };
}

function fight(starter, brain, kind, seed, fps) {
  const DT = 1 / fps;
  const rng = mulberry(seed);
  const ally = roster.create(starter, live.allyLevel);
  const foe = roster.create(foeFor(brain), live.foeLevel);
  const F = new LiveFight({ roster, rules, live, ...mods, ally, foe, temperament: brain === 'basic' ? null : brain, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng });
  const bot = makeBot(kind, mulberry(seed * 31 + 1), DT);
  const s = { patterns: 0, rings: 0, dodged: 0, parries: 0, perfect: 0, hitAmounts: [], byAttack: {}, res: { perfect: 0, good: 0, off: 0 }, surges: 0, throws: 0, catches: 0, lowThrows: 0, lowCatches: 0, rolls: 0, recalls: 0, knock: 0, leaps: 0 };
  const attackOf = {};
  const outcome = new Map(); // foe zone on the creature -> dodged | hit | parried | perfect (rings are counted per ZONE)
  let events = [];
  while (!F.over && F.time < MAX_T) {
    const inp = bot.frame(F, events);
    const share = F.foe.hp / F.foe.maxHp;
    events = F.step(DT, inp);
    for (const e of events) {
      if (e.type === 'windup' && e.side === 'foe') { s.patterns += 1; for (const z of F.zones) if (z.owner === 'foe' && attackOf[z.id] === undefined) attackOf[z.id] = z.attack ?? 'basic'; }
      else if (e.type === 'dodged' && e.side === 'foe') { if (!outcome.has(e.zone)) outcome.set(e.zone, 'dodged'); }
      else if (e.type === 'hit' && e.side === 'foe') {
        if (!e.grade) { s.hitAmounts.push(e.amount / e.maxHp); const k = attackOf[e.zone] ?? 'basic'; (s.byAttack[k] ??= []).push(e.amount / e.maxHp); }
        if (!outcome.has(e.zone)) outcome.set(e.zone, e.grade === 'perfect' ? 'perfect' : e.grade === 'resonant' ? 'parried' : 'hit');
      } else if (e.type === 'resonance') s.res[e.grade] += 1;
      else if (e.type === 'surge') s.surges += 1;
      else if (e.type === 'seal') { s.throws += 1; s.catches += e.caught ? 1 : 0; if (share < 0.25) { s.lowThrows += 1; s.lowCatches += e.caught ? 1 : 0; } }
      else if (e.type === 'roll') s.rolls += 1;
      else if (e.type === 'recall') s.recalls += 1;
      else if (e.type === 'knockdown') s.knock += 1;
      else if (e.type === 'leap') s.leaps += 1;
    }
  }
  for (const o of outcome.values()) { s.rings += 1; if (o === 'dodged') s.dodged += 1; if (o === 'parried' || o === 'perfect') s.parries += 1; if (o === 'perfect') s.perfect += 1; }
  const d = bot.stats.decisions;
  return { result: F.over ?? 'timeout', time: F.time, gaps: d.slice(1).map((t, i) => t - d[i]), ...s };
}

/** One table row: FIGHTS fights of a starter x brain x bot at a frame rate, summed. */
function row({ fps, brain, starter, kind }) {
  const out = { n: FIGHTS, results: {}, times: [], gaps: [], patterns: 0, rings: 0, dodged: 0, parries: 0, perfect: 0, hit: [], byAttack: {}, res: { perfect: 0, good: 0, off: 0 }, surges: 0, throws: 0, catches: 0, lowThrows: 0, lowCatches: 0, rolls: 0, recalls: 0, knock: 0, leaps: 0 };
  for (let i = 0; i < FIGHTS; i += 1) {
    const r = fight(starter, brain, kind, SEED * 1000 + i, fps);
    out.results[r.result] = (out.results[r.result] ?? 0) + 1;
    out.times.push(r.time);
    for (const g of r.gaps) out.gaps.push(g);
    for (const k of ['patterns', 'rings', 'dodged', 'parries', 'perfect', 'surges', 'throws', 'catches', 'lowThrows', 'lowCatches', 'rolls', 'recalls', 'knock', 'leaps']) out[k] += r[k];
    for (const g of ['perfect', 'good', 'off']) out.res[g] += r.res[g];
    for (const a of r.hitAmounts) out.hit.push(a);
    for (const [k, a] of Object.entries(r.byAttack)) (out.byAttack[k] ??= []).push(...a);
  }
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
  const mean = (a) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  return { ...out, time: med(out.times), gap: med(out.gaps), times: undefined, gaps: undefined, hitMean: mean(out.hit), hitN: out.hit.length, hit: undefined, byAttack: Object.fromEntries(Object.entries(out.byAttack).map(([k, a]) => [k, { mean: mean(a), n: a.length }])) };
}

if (!isMainThread) {
  parentPort.on('message', (task) => parentPort.postMessage({ task, r: row(task) }));
} else {
  const tasks = [];
  for (const fps of FPS_LIST) for (const brain of BRAINS) for (const starter of STARTERS) for (const kind of BOTS) tasks.push({ fps, brain, starter, kind });
  const res = {};
  const keyOf = (t) => `${t.fps}/${t.brain}/${t.starter}/${t.kind}`;
  const N = Math.max(1, Math.min(tasks.length, +(process.env.WORKERS ?? Math.max(1, os.cpus().length - 4))));
  await new Promise((done) => {
    let next = 0, left = tasks.length;
    for (let w = 0; w < N; w += 1) {
      const worker = new Worker(new URL(import.meta.url));
      const feed = () => { if (next < tasks.length) worker.postMessage(tasks[next++]); else worker.terminate(); };
      worker.on('message', ({ task, r }) => { res[keyOf(task)] = r; left -= 1; if (!left) done(); feed(); });
      worker.on('error', (e) => { console.error(e); process.exit(1); });
      feed();
    }
  });
  const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(new URL(p, import.meta.url))).digest('hex').slice(0, 8);
  const pct = (x) => `${Math.round(100 * x)}%`;
  console.log(`Live fight sim: Lv ${live.allyLevel} starter vs Lv ${live.foeLevel} ${FOE === 'cycle' ? 'spawnCycle species per brain' : FOE}, ${FIGHTS} fights per row, seed ${SEED}, input lag ${INPUT_LAG} s + frame + acceleration`);
  console.log(`foes.js ${md5('../src/battle/live/foes.js')}  live-foes.json ${md5('../data/live-foes.json')}  live.json ${md5('../data/live.json')}  live-moves.json ${md5('../data/live-moves.json')}  live-controls.json ${md5('../data/live-controls.json')}${Object.keys(OVERRIDE).length ? `  OVERRIDE ${JSON.stringify(OVERRIDE)}` : ''}`);
  console.log('zones = foe zones on your creature (a signature pattern throws several), dodged / parried per zone.');
  console.log('win = won + sealed. esc = the foe got away (not a win). res = Resonance presses per fight (perfect/good/off). seal = throws per fight, catch rate per throw (thrown under 25% foe HP).');
  const win = (r) => ((r.results.win ?? 0) + (r.results.sealed ?? 0)) / r.n;
  for (const fps of FPS_LIST) {
    console.log(`\n===== ${fps} fps (dt ${(1000 / fps).toFixed(1)} ms) =====`);
    for (const brain of BRAINS) {
      const ft = roster.species(foeFor(brain)).type;
      const tm = (s) => { const st = roster.species(s).type; return `${s} ${st}: foe's ${ft} hits x${roster.typeMultiplier(ft, st)}, its ${st} hits x${roster.typeMultiplier(st, ft)}`; };
      console.log(`\n-- brain ${brain} (foe ${foeFor(brain)}, ${ft}) -- ${STARTERS.map(tm).join(' | ')}`);
      console.log('starter    bot        win  sealed lose fled  esc  tout  med s  gap   zones dodged parried(perf)  res/f p/g/off   surge/f  seal/f catch(<25%)  roll/f knock/f');
      for (const starter of STARTERS) for (const kind of BOTS) {
        const r = res[`${fps}/${brain}/${starter}/${kind}`];
        const q = (k) => (r.results[k] ?? 0) / r.n;
        const resN = r.res.perfect + r.res.good + r.res.off;
        const f = (x) => (x / r.n).toFixed(1);
        console.log(`${starter.padEnd(10)} ${kind.padEnd(9)} ${pct(win(r)).padStart(4)} ${pct(q('sealed')).padStart(6)} ${pct(q('lose')).padStart(4)} ${pct(q('fled')).padStart(4)} ${pct(q('escaped')).padStart(4)} ${pct(q('timeout')).padStart(4)}  ${r.time.toFixed(1).padStart(5)} ${r.gap.toFixed(2).padStart(5)}  ${String(r.rings).padStart(5)}  ${pct(r.dodged / Math.max(1, r.rings)).padStart(4)}  ${pct(r.parries / Math.max(1, r.rings)).padStart(4)}(${pct(r.perfect / Math.max(1, r.rings))})  ${f(resN).padStart(5)} ${resN ? `${Math.round((100 * r.res.perfect) / resN)}/${Math.round((100 * r.res.good) / resN)}/${Math.round((100 * r.res.off) / resN)}` : '-'}`.padEnd(118) + `${f(r.surges).padStart(5)}  ${f(r.throws).padStart(6)} ${r.throws ? pct(r.catches / r.throws) : '-'}(${r.lowThrows ? pct(r.lowCatches / r.lowThrows) : '-'})`.padEnd(26) + `${f(r.rolls).padStart(6)} ${f(r.knock).padStart(6)}`);
      }
    }
    // An unanswered hit (the 'none' bot just stands there), per attack.
    if (BOTS.includes('none')) {
      console.log(`\nUnanswered foe hit, share of the creature's HP (mean, then per attack) at ${fps} fps:`);
      for (const brain of BRAINS) console.log(`  ${brain.padEnd(12)}`, STARTERS.map((s) => { const r = res[`${fps}/${brain}/${s}/none`]; return `${s} ${pct(r.hitMean)} [${Object.entries(r.byAttack).map(([k, a]) => `${k} ${pct(a.mean)}`).join(' ')}]`; }).join('  '));
    }
  }

  // Targets, judged at 30 fps (the frame rate the game was played at in headless play-tests), or at
  // the only frame rate run.
  const JF = FPS_LIST.includes(30) ? 30 : FPS_LIST[0];
  const problems = [];
  const g = (b, s, k) => res[`${JF}/${b}/${s}/${k}`];
  for (const b of BRAINS) {
    for (const s of STARTERS) {
      const band = (k, lo, hi) => { const r = g(b, s, k); if (r && (win(r) < lo || win(r) > hi)) problems.push(`${b}/${s}: ${k} wins ${pct(win(r))} (target ${Math.round(100 * lo)}-${Math.round(100 * hi)}%)`); };
      band('human', 0.55, 0.8);
      band('average', 0.45, 0.7);
      band('expert', 0.9, 1);
      for (const k of CHEESE) band(k, 0, 0.1);
      for (const k of ['human', 'average']) { const r = g(b, s, k); if (r && (r.time < 25 || r.time > 45)) problems.push(`${b}/${s}: ${k} median fight ${r.time.toFixed(0)} s (target 25-45)`); }
      const n = g(b, s, 'none'); if (n && (n.hitMean < 0.18 || n.hitMean > 0.3)) problems.push(`${b}/${s}: an unanswered hit takes ${pct(n.hitMean)} of HP (target 18-30%)`);
    }
    // Resonance's worth, pooled over starters (one starter's 400-fight difference swings ~7 points).
    for (const [k, k0] of [['human', 'human0'], ['average', 'average0']]) {
      const rs = STARTERS.map((s) => [g(b, s, k), g(b, s, k0)]).filter(([x, y]) => x && y);
      if (!rs.length) continue;
      const d = rs.reduce((p, [x, y]) => p + win(x) - win(y), 0) / rs.length;
      console.log(`${b}: Resonance presses add ${d >= 0 ? '+' : ''}${Math.round(100 * d)} win points to ${k} (pooled over ${rs.length} starter(s), ${JF} fps; per starter ${rs.map(([x, y]) => `${Math.round(100 * (win(x) - win(y)))}`).join('/')})`);
      if (d > 0.12) problems.push(`${b}: Resonance adds +${Math.round(100 * d)} win points to ${k} (target <= +12)`);
    }
    // Seal Cards thrown under 25% HP by the three playing bots.
    const sr = STARTERS.flatMap((s) => ['human', 'average', 'expert'].map((k) => g(b, s, k))).filter(Boolean);
    const lt = sr.reduce((p, r) => p + r.lowThrows, 0), lc = sr.reduce((p, r) => p + r.lowCatches, 0);
    if (lt) { console.log(`${b}: Seal Cards under 25% foe HP catch ${pct(lc / lt)} per throw (${lt} throws), ${(lt / Math.max(1, lc)).toFixed(1)} throws per catch`); if (lt / Math.max(1, lc) > 3.2) problems.push(`${b}: a Seal Card under 25% HP needs ${(lt / Math.max(1, lc)).toFixed(1)} throws per catch (target ~3)`); }
  }
  console.log(problems.length ? `\nProblems (at ${JF} fps):\n- ${problems.join('\n- ')}` : `\nEverything inside the targets (at ${JF} fps).`);
}

// Tests for the live fight's move behaviours, Resonance, Bond, Surge and chains (src/battle/live/moves.js,
// data/live-moves.json). Node only: plays LiveFight like scripts/sim-live.mjs, prints PASS/FAIL per
// assertion and exits non-zero on any failure.
//   node scripts/test-live-moves.mjs
//   BASELINE=<file> node scripts/test-live-moves.mjs   also runs scripts/sim-live.mjs with an EMPTY
//       behaviours map (the file on disk is patched in memory, not edited) and compares it byte for byte
//       with <file> (saved from the sim before moves.js changed). FIGHTS for that run: the sim's default.
//   RES_FIGHTS=100 (default) fights per starter for the resonance-bot comparison.
import fs from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const LIVE = J('live.json');
const MOVES = J('live-moves.json');
const CONTROLS = J('live-controls.json');
const DT = 1 / 60;

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` - ${info}` : ''}`); if (!ok) failed += 1; };

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** A fight. passive: the foe never attacks (its opening rest never ends). kit: your creature's moves. */
function make({ starter = 'cinderlet', foe = 'bramblehog', kit = null, passive = true, seed = 7, moves = MOVES, foeAt = { x: 9, z: 0 } } = {}) {
  const live = structuredClone(LIVE);
  if (kit) live.kits[starter] = kit;
  if (passive) live.foeAi.openRest = 1e9;
  return new LiveFight({ roster, rules, live, foes: {}, moves, controls: CONTROLS, ally: roster.create(starter, live.allyLevel), foe: roster.create(foe, live.foeLevel), allyAt: { x: 1.4, z: 0 }, foeAt, apprenticeAt: { x: 0, z: 0 }, rng: mulberry(seed) });
}

/** Steps the fight; each(F, inp) may edit the step's input or the fight; stop(F, events) ends the run early. */
function run(F, { seconds = 4, input = {}, each = null, stop = null } = {}) {
  const log = [];
  const zones = new Map();
  let bad = 0;
  const end = F.time + seconds;
  while (!F.over && F.time < end) {
    const inp = { apprentice: { x: 0, z: 0 }, command: null, parryAt: null, ...(typeof input === 'function' ? input(F) : input) };
    each?.(F, inp);
    const ev = F.step(DT, inp);
    log.push(...ev);
    for (const z of F.zones) if (!zones.has(z.id)) zones.set(z.id, z);
    for (const p of [F.ally.at, F.foe.at, F.app.at, ...F.zones.map((z) => ({ x: z.x, z: z.z }))]) if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) bad += 1;
    input = typeof input === 'function' ? input : {};
    if (stop?.(F, ev)) break;
  }
  return { log, zones: [...zones.values()], bad };
}
const once = (cmd) => { let sent = false; return () => { if (sent) return {}; sent = true; return { command: cmd }; }; };
const allyZones = (r) => r.zones.filter((z) => z.owner === 'ally');
const allyHits = (r) => r.log.filter((e) => e.type === 'hit' && e.side === 'ally');

// ---- 1. each style produces its shape and lands on a foe that stands still ----
const STYLE_MOVES = { lunge: 'tackle', slam: 'bramble-burst', spin: 'flame-lash', breath: 'gust', projectile: 'ember', 'rear-cast': 'thorn-snare' };
const SHAPE = { lunge: 'strip', slam: 'circle', spin: 'circle', breath: 'cone', projectile: 'bolt', 'rear-cast': 'circle' };
for (const [style, id] of Object.entries(STYLE_MOVES)) {
  const F = make({ kit: [id, 'tackle', 'ember', 'kindle'] });
  let maxX = -Infinity;
  const r = run(F, { seconds: 4, input: once(0), stop: (F2) => { maxX = Math.max(maxX, F2.ally.at.x); return false; } });
  const zs = allyZones(r);
  const shapes = [...new Set(zs.map((z) => z.shape))];
  const windup = r.log.find((e) => e.type === 'windup' && e.side === 'ally');
  const hit = allyHits(r).length;
  let extra = true, note = '';
  if (style === 'spin') { extra = zs.length === MOVES.styles.spin.ticksPerHit * (roster.move(id).hits || 1); note = ` ${zs.length} ticks`; }
  if (style === 'rear-cast') { extra = zs.every((z) => z.track === 'foe'); note = ' track foe'; }
  if (style === 'slam') { extra = zs.every((z) => z.track === 'ally' && z.r === MOVES.styles.slam.radius); note = ' around the creature'; }
  if (style === 'lunge') { extra = maxX > F.foe.at.x + F.ally.rad + F.foe.rad; note = ` dashes out past the foe (creature x ${maxX.toFixed(2)}, foe x ${F.foe.at.x.toFixed(2)})`; }
  check(`style ${style}: shape ${SHAPE[style]}, pad body, windup event, lands${note}`, shapes.length === 1 && shapes[0] === SHAPE[style] && zs.every((z) => z.pad === 'body') && !!windup && windup.impactIn > 0 && hit > 0 && extra && r.bad === 0,
    `shapes ${shapes.join(',')}, zones ${zs.length}, hits ${hit}, impactIn ${windup?.impactIn?.toFixed(2)}`);
}
{
  const F = make({ kit: ['kindle', 'tackle', 'ember', 'gust'] });
  const r = run(F, { seconds: 12, input: once(0) });
  const aura = r.log.find((e) => e.type === 'aura'), end = r.log.find((e) => e.type === 'aura-end'), sup = r.log.find((e) => e.type === 'support');
  check('style support: buff + support event + aura, aura-end after buff.seconds', !!sup && !!aura && aura.stat === 'atk' && !!end && Math.abs(end.t - aura.until) < 0.05 && F.ally.buffs.length === 1, `aura ${aura?.t}..${aura?.until?.toFixed(2)}, end ${end?.t}`);
}

// ---- 2. a bolt misses a foe that moves out of its path, and hits one that stands ----
{
  const shoot = (moveFoe) => {
    const F = make({ kit: ['ember', 'tackle', 'gust', 'kindle'] });
    const hp = F.foe.hp;
    let sidestep = 0;
    const r = run(F, { seconds: 3, input: once(0), each: (F2) => { if (moveFoe && F2.zones.some((z) => z.shape === 'bolt') && sidestep < 2.5) { F2.foe.at = { x: F2.foe.at.x, z: F2.foe.at.z + 0.2 }; sidestep += 0.2; } } });
    return { F, r, hp };
  };
  const still = shoot(false), moved = shoot(true);
  check('projectile: bolt hits a foe that stands still', allyHits(still.r).length > 0 && still.F.foe.hp < still.hp);
  check('projectile: bolt misses a foe that sidesteps after the throw', allyHits(moved.r).length === 0 && moved.F.foe.hp === moved.hp && moved.r.log.some((e) => e.type === 'dodged' && e.side === 'ally'), `foe hp ${moved.F.foe.hp}/${moved.hp}`);
}

// ---- 3. rear-cast follows the foe until it locks, then stays ----
{
  const F = make({ kit: ['thorn-snare', 'tackle', 'ember', 'kindle'] });
  let follow = 0, followSteps = 0, after = 0, lockedAt = null, moved = 0;
  const r = run(F, {
    seconds: 4, input: once(0),
    each: (F2) => { if (F2.zones.some((z) => z.owner === 'ally')) { F2.foe.at = { x: F2.foe.at.x, z: F2.foe.at.z + 0.1 }; moved += 0.1; } },
    stop: (F2) => {
      const z = F2.zones.find((q) => q.owner === 'ally' && !q.done);
      if (!z) return false;
      if (!z.locked) { follow = Math.max(follow, Math.hypot(z.x - F2.foe.at.x, z.z - F2.foe.at.z)); followSteps += 1; }
      else { lockedAt ??= { x: z.x, z: z.z }; after = Math.max(after, Math.hypot(z.x - lockedAt.x, z.z - lockedAt.z)); }
      return false;
    },
  });
  // The core moves the anchor to the foe's position as it stood at the start of stepZones; the test
  // moves the foe before the step, so they agree exactly.
  check('rear-cast: zone follows the foe until the lock', followSteps > 10 && follow < 1e-9, `${followSteps} steps, max gap ${follow.toExponential(1)} m`);
  check('rear-cast: zone stays put after the lock while the foe walks on', lockedAt !== null && after < 1e-9 && moved > 1, `moved after lock ${after}`);
  check('rear-cast: a foe that walks out of the locked zone is missed', allyHits(r).length === 0 && r.log.some((e) => e.type === 'dodged' && e.side === 'ally'));
}

// ---- 4. Resonance: windows at landings, a timed press raises damage ----
const pressedOnce = new WeakSet();
const slamFight = (seed, pressAt) => {
  const F = make({ kit: ['bramble-burst', 'tackle', 'ember', 'kindle'], seed });
  const hp = F.foe.hp;
  let impact = null, win = null, winAt = null;
  const r = run(F, {
    seconds: 3,
    input: (F2) => {
      const z = F2.zones.find((q) => q.owner === 'ally');
      if (z && impact === null) { impact = z.impact; win = F2.windows.find((w) => w.resonance && w.zone === z.id); winAt = win?.at ?? null; }
      const out = F2.time < DT * 1.5 ? { command: 0 } : {};
      // A press is delivered at the step whose time it is (the sim's convention: parryAt = F.time).
      if (impact !== null && pressAt !== null && F2.time + DT >= impact + pressAt - 1e-9 && !pressedOnce.has(F2)) { pressedOnce.add(F2); out.parryAt = F2.time + DT; }
      return out;
    },
  });
  return { F, r, dmg: hp - F.foe.hp, impact, win, winAt };
};
{
  const none = slamFight(11, null);
  check('resonance: a window opens at the landing (slam: at = zone impact, then the step it resolved)', none.winAt !== null && Math.abs(none.winAt - none.impact) < 1e-9 && none.win.at - none.impact < DT + 1e-9, `opened at ${none.winAt?.toFixed(3)}, impact ${none.impact?.toFixed(3)}, resolved ${none.win?.at?.toFixed(3)}`);
  const perfect = slamFight(11, -0.016);
  const ev = perfect.r.log.find((e) => e.type === 'resonance');
  check('resonance: perfect press just before the landing grades perfect and raises damage (same seed)', ev?.grade === 'perfect' && ev.before && perfect.dmg > none.dmg, `damage ${none.dmg} -> ${perfect.dmg}, ratio ${(perfect.dmg / none.dmg).toFixed(2)} (scale ${MOVES.resonance.scale.perfect})`);
  const lateGood = slamFight(11, 0.1);
  const ev2 = lateGood.r.log.find((e) => e.type === 'resonance');
  const bonus = lateGood.r.log.find((e) => e.type === 'hit' && e.bonus);
  check('resonance: a good press after the landing adds a bonus hit', ev2?.grade === 'good' && !ev2.before && !!bonus && bonus.resonance === 'good' && lateGood.dmg > none.dmg, `damage ${none.dmg} -> ${lateGood.dmg}`);
  const off = slamFight(11, -0.18);
  const ev3 = off.r.log.find((e) => e.type === 'resonance');
  check('resonance: a press inside the window but outside good is used up with no bonus', ev3?.grade === 'off' && off.dmg === none.dmg, `damage ${off.dmg}`);
  check('resonance: no grade on side-ally hit events (staging prints PERFECT PARRY for grade)', [none, perfect, lateGood].every((x) => allyHits(x.r).every((e) => !e.grade)));
  // A contact zone: the window moves to the real landing.
  const F = make({ kit: ['tackle', 'ember', 'gust', 'kindle'] });
  let landT = null;
  const r = run(F, { seconds: 3, input: once(0), stop: (F2, ev) => { if (ev.some((e) => e.type === 'hit' && e.side === 'ally')) landT = F2.time; return false; } });
  const z = allyZones(r)[0];
  check('resonance: lunge window follows the actual contact', !!z?.window && landT !== null && Math.abs(z.window.at - landT) < 1e-9, `window at ${z?.window?.at?.toFixed(3)}, contact ${landT?.toFixed(3)}`);
}

// ---- 4b. one press per move: the first Space after the windup starts takes the window ----
{
  // Space every 0.15 s from just after the windup starts (both ends of the spam's phase): the first press
  // is far from the landing, so it grades 'off', and every later press (through the landing) is ignored.
  for (const [style, id] of Object.entries(STYLE_MOVES)) {
    for (const phase of [0.01, 0.149]) {
      const F = make({ kit: [id, 'tackle', 'ember', 'kindle'] });
      let start = null, next = null;
      const r = run(F, {
        seconds: 4, input: once(0),
        each: (F2, inp) => {
          if (start === null) return;
          if (F2.time + DT >= next) { inp.parryAt = F2.time + DT; next += 0.15; }
        },
        stop: (F2, ev) => { const w = ev.find((e) => e.type === 'windup' && e.side === 'ally'); if (w && start === null) { start = w.t; next = start + phase; } return false; },
      });
      const res = r.log.filter((e) => e.type === 'resonance');
      check(`resonance spam (${style}, phase ${phase}): one press graded, and it is 'off'; no bonus hit`, start !== null && res.length === 1 && res[0].grade === 'off' && !r.log.some((e) => e.type === 'hit' && e.bonus) && allyZones(r).every((z) => !z.resonance), `${res.length} graded (${res.map((e) => `${e.grade} ${e.offset}`).join(', ')})`);
    }
  }
  // A good press before a spin's first tick lands makes every tick stronger, and fills Bond once.
  // With interval 0.05 the press (0.1 s before the first tick) comes in the windup, before any tick is
  // thrown: it is kept and applied as they are thrown.
  for (const [label, interval, preThrow] of [['after its ticks are thrown', MOVES.styles.spin.interval, false], ['in its windup, before any tick is thrown', 0.05, true]]) {
    const moves = structuredClone(MOVES);
    moves.styles.spin.interval = interval;
    const F = make({ kit: ['flame-lash', 'tackle', 'ember', 'kindle'], moves });
    let land = null, fireAt = null, pressed = false;
    const r = run(F, {
      seconds: 4, input: once(0),
      each: (F2, inp) => { if (land !== null && !pressed && F2.time + DT >= land - 0.1) { pressed = true; inp.parryAt = F2.time + DT; } },
      stop: (F2, ev) => { const w = ev.find((e) => e.type === 'windup' && e.side === 'ally'); if (w) { land = w.t + w.impactIn; fireAt = w.t + LIVE.styles.spin.windup; } return false; },
    });
    const ev = r.log.find((e) => e.type === 'resonance');
    const ticks = allyZones(r);
    const bonds = r.log.filter((e) => e.type === 'bond' && e.why === 'good').length;
    const want = MOVES.styles.spin.tickScale * MOVES.resonance.scale.good;
    check(`resonance: a good press on a spin ${label} strengthens every tick and fills Bond once`, ev?.grade === 'good' && (ev.zone === null) === preThrow && (ev.t < fireAt) === preThrow && ticks.length > 1 && ticks.every((z) => z.resonance === 'good' && Math.abs(z.scale - want) < 1e-9) && bonds === 1,
      `grade ${ev?.grade} at ${ev?.t} (fire ${fireAt?.toFixed(3)}), ticks ${ticks.map((z) => z.scale.toFixed(3)).join('/')}, bond fills ${bonds}`);
  }
}

// ---- 5. one press never grades both a foe parry and a resonance ----
// (A press that would land a parry is always the parry's - live.js press() - so the foe lands 0.4 s after
// your creature: a press at your landing is then outside the parry window and goes to Resonance.)
{
  for (const [label, near] of [['near the parry', 'parry'], ['near the landing', 'landing']]) {
    const F = make({ kit: ['bramble-burst', 'tackle', 'ember', 'kindle'], seed: 3 });
    let mine = null, theirs = null, pressed = false;
    const r = run(F, {
      seconds: 3,
      input: (F2) => {
        const out = F2.time < DT * 1.5 ? { command: 0 } : {};
        mine ??= F2.zones.find((q) => q.owner === 'ally') ?? null;
        if (mine && !theirs) {
          theirs = F2.telegraph({ owner: 'foe', shape: 'circle', x: F2.ally.at.x, z: F2.ally.at.z, r: 2, track: 'ally', lockAt: mine.impact - 0.4, impact: mine.impact + 0.4, targets: ['ally'], parryable: true, move: F2.move('tackle'), scale: 1 });
        }
        const at = theirs && (near === 'parry' ? theirs.impact - 0.01 : mine.impact - 0.01);
        if (theirs && !pressed && F2.time + DT >= at) { pressed = true; out.parryAt = F2.time + DT; }
        return out;
      },
    });
    const res = r.log.filter((e) => e.type === 'resonance').length;
    const parry = theirs?.pressed !== null && theirs?.pressed !== undefined ? 1 : 0;
    check(`press ${label}: exactly one of parry / resonance takes it`, pressed && res + parry === 1 && (near === 'parry' ? parry === 1 : res === 1), `resonance ${res}, parry ${parry}`);
  }
}

// ---- 6. Bond fills from resonant hits; Surge fires only when full and spends it ----
/** Presses Space exactly at every resonance window (and nothing else); cycles the kit's attacks. */
function resonantDriver({ surgeWhenFull = false } = {}) {
  const done = new WeakSet();
  return (F) => {
    const out = {};
    const w = F.windows.find((q) => q.resonance && !q.done && !done.has(q) && F.time + DT >= q.at - 1e-9);
    if (w) { done.add(w); out.parryAt = F.time + DT; }
    if (!F.ally.act) { const i = F.ally.cool.findIndex((c, k) => c <= 0 && F.move(F.ally.kit[k]).power); if (i >= 0) out.command = i; }
    if (surgeWhenFull && F.bond >= F.bondMax) out.surge = F.time;
    return out;
  };
}
{
  const F = make({ kit: ['tackle', 'bramble-burst', 'ember', 'gust'], seed: 5 });
  F.foe.hp = F.foe.maxHp = 100000;
  const r0 = run(F, { seconds: 0.1, input: { surge: 0.05 } });
  check('surge: pressed with an empty gauge does nothing but say so', !r0.log.some((e) => e.type === 'surge') && r0.log.some((e) => e.type === 'surge-empty' && e.reason === 'bond'));
  const drive = resonantDriver();
  let fullAt = null;
  const r = run(F, { seconds: 40, input: drive, stop: (F2) => { if (F2.bond >= F2.bondMax) fullAt = F2.time; return fullAt !== null; } });
  const fills = r.log.filter((e) => e.type === 'bond');
  check('bond: perfect resonant hits fill the gauge to full', fullAt !== null && F.bond === F.bondMax && fills.some((e) => e.why === 'perfect') && fills.some((e) => e.why === 'landed'), `full at ${fullAt?.toFixed(1)} s after ${fills.length} fills`);
  F.bond = F.bondMax * 0.9;
  const r1 = run(F, { seconds: 0.05, input: { surge: F.time } });
  check('surge: 90% gauge is not enough', !r1.log.some((e) => e.type === 'surge') && F.bond === F.bondMax * 0.9);
  F.bond = F.bondMax;
  while (F.ally.act) run(F, { seconds: DT });
  const hp = F.foe.hp;
  let sent = false;
  const r2 = run(F, { seconds: 4, each: (F2, inp) => { if (!sent) { inp.surge = F2.time; sent = true; } } });
  const surge = r2.log.find((e) => e.type === 'surge');
  const sig = MOVES.surge.types[F.ally.type];
  const sz = allyZones(r2).filter((z) => z.move.id === sig.move);
  const sh = allyHits(r2).filter((e) => e.id === sig.move);
  check(`surge: full gauge fires ${sig.move} (${sig.style}) for a ${F.ally.type} creature and spends the gauge`, !!surge && surge.id === sig.move && sz.length > 0 && sz.every((z) => z.surge) && sh.length > 0 && F.foe.hp < hp && F.bond === 0,
    `zones ${sz.length} (${sz[0]?.shape}, r ${sz[0]?.r}), hits ${sh.length}, damage ${hp - F.foe.hp}, bond after ${F.bond}`);
  check('surge: the surge move itself fills no bond', !r2.log.some((e) => e.type === 'bond' && e.by > 0));
}
{
  // A surge broken off before it fires gives the gauge back.
  const F = make({ kit: ['tackle', 'ember', 'gust', 'kindle'], seed: 9 });
  F.bond = F.bondMax;
  let cancelled = false;
  const r = run(F, { seconds: 2, input: once(null), each: (F2, inp) => { if (F2.time < DT * 1.5) inp.surge = F2.time; if (!cancelled && F2.ally.act?.surge && F2.ally.act.phase === 'windup') { F2.cancel('step'); cancelled = true; } } });
  check('surge: broken off before it fires -> zones fizzle, gauge refunded', cancelled && r.log.some((e) => e.type === 'surge') && F.bond === F.bondMax && r.log.some((e) => e.why === 'refund') && allyHits(r).length === 0, `bond ${F.bond}`);
}
{
  // A slam broken off in its windup never lands.
  const F = make({ kit: ['bramble-burst', 'tackle', 'ember', 'kindle'] });
  let cancelled = false;
  const r = run(F, { seconds: 2, input: once(0), each: (F2) => { if (!cancelled && F2.ally.act?.phase === 'windup') { F2.cancel('step'); cancelled = true; } } });
  check('cancel: a slam broken off in its windup fizzles (no hit)', cancelled && r.log.some((e) => e.type === 'fizzle') && allyHits(r).length === 0);
}

/** A locked foe zone on your creature that lands late (so it holds still meanwhile). */
const holdZone = (F, seconds) => F.telegraph({ owner: 'foe', shape: 'circle', x: F.ally.at.x, z: F.ally.at.z, r: 0.1, lockAt: F.time, impact: F.time + seconds, targets: ['ally'], parryable: false, move: F.move('tackle'), scale: 0 });
{
  // Held in its windup by a locked foe zone, a slam still lands on time; a step after that must not
  // make it free (cooldown) - nor refund a Surge whose hit already landed.
  for (const surge of [false, true]) {
    const F = make({ starter: 'tuskit', kit: ['bramble-burst', 'tackle', 'mud-kick', 'stone-skin'], seed: 21, foeAt: { x: 4.5, z: 0 } });
    if (surge) F.bond = F.bondMax;
    let held = null, landed = false, cancelled = false;
    const id = surge ? MOVES.surge.types.earth.move : 'bramble-burst';
    const r = run(F, {
      seconds: 3, input: surge ? {} : once(0),
      each: (F2, inp) => {
        if (surge && F2.time < DT * 1.5) inp.surge = F2.time;
        if (!held && F2.ally.act?.phase === 'windup') held = holdZone(F2, 2);
        if (landed && !cancelled) { F2.cancel('step'); cancelled = true; }
      },
      stop: (F2, ev) => { if (ev.some((e) => e.type === 'hit' && e.side === 'ally' && e.id === id)) landed = true; return cancelled && F2.time > 1.5; },
    });
    if (surge) check('held surge: lands while held, then a step breaks it off -> no refund', landed && cancelled && F.bond === 0 && !r.log.some((e) => e.why === 'refund'), `bond ${F.bond}`);
    else check('held slam: lands while held, then a step breaks it off -> cooldown still paid', landed && cancelled && F.ally.cool[0] > 0, `cooldown ${F.ally.cool[0].toFixed(2)}`);
  }
}
{
  // A Surge paid while the creature is held, then a step before its first move step: refunded.
  const F = make({ kit: ['tackle', 'ember', 'gust', 'kindle'], seed: 23 });
  F.bond = F.bondMax;
  holdZone(F, 3);
  let cancelled = false;
  const r = run(F, { seconds: 0.5, each: (F2, inp) => { if (F2.time < DT * 1.5) inp.surge = F2.time; else if (!cancelled && F2.ally.act?.surge) { F2.cancel('step'); cancelled = true; } } });
  check('surge paid while held and broken off before its first step -> refunded', cancelled && r.log.some((e) => e.type === 'surge') && F.bond === F.bondMax && r.log.some((e) => e.why === 'refund'), `bond ${F.bond}`);
}
{
  // A bolt that missed (the foe sidestepped) must not take a parry press meant for a foe zone.
  const F = make({ kit: ['ember', 'tackle', 'gust', 'kindle'], seed: 25 });
  let bolt = null, foeZone = null, pressed = false, boltAliveAtPress = false;
  const r = run(F, {
    seconds: 3, input: once(0),
    each: (F2, inp) => {
      bolt ??= F2.zones.find((z) => z.shape === 'bolt') ?? null;
      if (bolt && !bolt.done && F2.foe.at.z < 2.5) F2.foe.at = { x: F2.foe.at.x, z: F2.foe.at.z + 0.2 };
      const passed = bolt && !bolt.done && bolt.x > F2.foe.at.x + 0.5;
      if (passed && !foeZone) foeZone = F2.telegraph({ owner: 'foe', shape: 'circle', x: F2.ally.at.x, z: F2.ally.at.z, r: 2, track: 'ally', lockAt: F2.time + 0.05, impact: F2.time + 0.25, targets: ['ally'], parryable: true, move: F2.move('tackle'), scale: 1 });
      if (foeZone && !pressed && F2.time + DT >= foeZone.impact - 0.02) { pressed = true; boltAliveAtPress = !bolt.done; inp.parryAt = F2.time + DT; }
    },
  });
  check('a bolt that missed does not take a parry press', pressed && boltAliveAtPress && foeZone.pressed !== null && !r.log.some((e) => e.type === 'resonance'), `bolt in flight at the press: ${boltAliveAtPress}, parry pressed: ${foeZone?.pressed !== null}`);
}

// ---- 7. chains ----
{
  const chainRun = (delay) => {
    const F = make({ kit: ['tackle', 'ember', 'gust', 'kindle'], seed: 13 });
    let landT = null, sent = false;
    const r = run(F, {
      seconds: 5,
      input: (F2) => {
        const out = F2.time < DT * 1.5 ? { command: 0 } : {};
        if (landT !== null && !sent && F2.time >= landT + delay) { out.command = 1; sent = true; }
        return out;
      },
      stop: (F2, ev) => { if (landT === null && ev.some((e) => e.type === 'hit' && e.side === 'ally')) landT = F2.time; return false; },
    });
    const z2 = allyZones(r).find((z) => z.move.id === 'ember');
    return { chain: r.log.find((e) => e.type === 'chain'), scale: z2?.scale, hit: allyHits(r).find((e) => e.id === 'ember') };
  };
  const quick = chainRun(0.5), slow = chainRun(MOVES.chain.window + 0.5);
  const want = 1 + MOVES.chain.step;
  check('chain: a command 0.5 s after a landing chains (bonus on its hits)', !!quick.chain && quick.chain.n === 1 && Math.abs(quick.scale - want) < 1e-9 && !!quick.hit, `scale ${quick.scale}`);
  check(`chain: a command ${MOVES.chain.window + 0.5} s after does not`, !slow.chain && slow.scale === 1 && !!slow.hit, `scale ${slow.scale}`);
}

// ---- 8. full fights: no NaN, sane length; a bot that resonates and surges vs one that does not ----
const LOCK_REACT = 0.33, SPREAD = 0.26, INPUT_LAG = 0.08;
/** The sim's 'human' bot (scripts/sim-live.mjs makeHuman, not strafing), plus optional Resonance presses and Surge. */
function makeHuman(rng, res = null) {
  const me = { x: 0, z: 0 };
  let seen = -1, plan = null, nextCmd = 0;
  const planned = new WeakMap();
  const step = (dir, F) => { const dx = F.foe.at.x - me.x, dz = F.foe.at.z - me.z, l = Math.hypot(dx, dz) || 1; me.x += (-dz / l) * dir * 3.6 * DT; me.z += (dx / l) * dir * 3.6 * DT; };
  return {
    decide(F) {
      const out = { command: null, parryAt: null, apprentice: me };
      const z = F.threat(), t = F.time;
      if (z && z.start !== seen && t > z.start + 0.35) {
        seen = z.start; const r = rng();
        plan = r < 0.45 ? { k: 'walk', until: z.impact + 0.2, dir: rng() < 0.5 ? 1 : -1, react: LOCK_REACT + (rng() - 0.5) * SPREAD } : r < 0.85 ? { k: 'parry', at: z.impact - 0.05 + (rng() - 0.5) * 0.18 } : { k: 'ignore' };
      }
      if (plan?.k === 'walk') { if (z?.locked && plan.lockAt === undefined) plan.lockAt = t; if (t >= plan.until) plan = null; else if (plan.lockAt !== undefined && t >= plan.lockAt + plan.react + INPUT_LAG) step(plan.dir, F); }
      if (plan?.k === 'parry' && t >= plan.at) { out.parryAt = t; plan = null; }
      if (res) {
        for (const w of F.windows) {
          if (!w.resonance || w.done) continue;
          if (!planned.has(w)) planned.set(w, rng() < res.p ? { err: gauss(rng) * res.err, sent: false } : { sent: true });
          const p = planned.get(w);
          if (!p.sent && out.parryAt === null && t >= w.at + p.err) { out.parryAt = t; p.sent = true; }
        }
        if (F.bond >= F.bondMax && !F.ally.act?.surge) out.surge = t;
      }
      if (t >= nextCmd && !F.ally.act) {
        nextCmd = t + 0.6;
        const v = F.view(); const busy = z && z.impact - t < 0.9;
        const ready = v.moves.map((m, i) => i).filter((i) => v.moves[i].cool <= 0);
        if (!busy && ready.length) out.command = ready[Math.floor(rng() * ready.length)];
      }
      return out;
    },
  };
}
function playFight(starter, seed, res, moves = MOVES, kit = null) {
  const F = make({ starter, passive: false, seed, moves, kit });
  const bot = makeHuman(mulberry(seed * 31 + 1), res);
  let bad = 0, surges = 0, resonant = 0, presses = 0, parries = 0, bonds = 0;
  while (!F.over && F.time < 240) {
    for (const e of F.step(DT, bot.decide(F))) { if (e.type === 'surge') surges += 1; if (e.type === 'resonance') presses += 1; if (e.type === 'resonance' && e.grade !== 'off') resonant += 1; if (e.type === 'parry-press') parries += 1; }
    for (const p of [F.ally.at, F.foe.at, ...F.zones.map((q) => ({ x: q.x, z: q.z }))]) if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) bad += 1;
    if (F.bond > bonds) bonds = F.bond;
  }
  return { result: F.over ?? 'timeout', time: F.time, bad, surges, resonant, presses, parries };
}
const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
const RES_FIGHTS = +(process.env.RES_FIGHTS ?? 100);
const RES = { p: 0.7, err: 0.06 };
{
  let bad = 0, longest = 0;
  // Every style, in full fights against the attacking foe (the starters' kits never use slam or rear-cast).
  const allKit = [['bramble-burst', 'thorn-snare', 'flame-lash', 'gust'], ['tackle', 'ember', 'quake-stomp', 'kindle']];
  for (const kit of allKit) for (let i = 0; i < 20; i += 1) { const x = playFight('cinderlet', 500 + i, RES, MOVES, kit); bad += x.bad; longest = Math.max(longest, x.time); }
  check('full fights with every style: no NaN positions', bad === 0, `${bad} bad`);
  console.log('\nHuman bot (the sim\'s), with and without Resonance presses (p 0.7, sd 0.06 s) + Surge, behaviours mapped:');
  console.log('starter    bot          win  lose  timeout  median s  max s  surges/fight  resonant/fight  presses to own windows/fight  parry presses/fight');
  for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
    for (const [label, res] of [['human', null], ['human+res', RES]]) {
      const R = Array.from({ length: RES_FIGHTS }, (_, i) => playFight(starter, 7000 + i, res));
      bad += R.reduce((s, x) => s + x.bad, 0);
      longest = Math.max(longest, ...R.map((x) => x.time));
      const n = (k) => Math.round((100 * R.filter((x) => x.result === k).length) / R.length);
      console.log(`${starter.padEnd(10)} ${label.padEnd(11)} ${String(n('win')).padStart(4)}% ${String(n('lose')).padStart(4)}% ${String(n('timeout')).padStart(7)}%  ${med(R.map((x) => x.time)).toFixed(1).padStart(8)}  ${Math.max(...R.map((x) => x.time)).toFixed(0).padStart(5)}  ${(R.reduce((s, x) => s + x.surges, 0) / R.length).toFixed(2).padStart(12)}  ${(R.reduce((s, x) => s + x.resonant, 0) / R.length).toFixed(1).padStart(14)}  ${(R.reduce((s, x) => s + x.presses, 0) / R.length).toFixed(1).padStart(28)}  ${(R.reduce((s, x) => s + x.parries, 0) / R.length).toFixed(1).padStart(19)}`);
    }
  }
  console.log('');
  check('full fights (human bots, mapped behaviours): no NaN positions', bad === 0, `${bad} bad`);
  check('full fights end within 90 s', longest <= 90, `longest ${longest.toFixed(1)} s`);
}

// ---- 9. with an EMPTY behaviours map the sim is byte-identical to the baseline ----
if (process.env.BASELINE) {
  const patch = `import fs from 'fs'; const r = fs.readFileSync; fs.readFileSync = (p, ...a) => { const s = r(p, ...a); return String(p).replace(/\\\\/g, '/').endsWith('data/live-moves.json') ? JSON.stringify({ ...JSON.parse(String(s)), behaviours: {} }) : s; };`;
  const env = { ...process.env }; delete env.FIGHTS;
  const sim = fileURLToPath(new URL('./sim-live.mjs', import.meta.url));
  const out = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(patch)}`, sim], { env, encoding: 'utf8', maxBuffer: 1 << 26 });
  const want = fs.readFileSync(process.env.BASELINE, 'utf8');
  check('empty behaviours map: sim-live.mjs output byte-identical to the baseline', out.status === 0 && out.stdout === want, out.status !== 0 ? out.stderr.slice(0, 400) : `${out.stdout.length} vs ${want.length} bytes`);
} else console.log('SKIP empty-map identity (set BASELINE=<saved sim-live output>)');

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);

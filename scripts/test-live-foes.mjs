// Tests the live fight's foe brains and your creature's will (src/battle/live/foes.js, will.js,
// data/live-foes.json) in Node: plays fights against each archetype with simple scripted players
// and checks the rules every foe must keep so the player can always answer.
//   node scripts/test-live-foes.mjs
import fs from 'fs';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';
import { contains } from '../src/battle/live/zones.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const live = J('live.json');
const foesData = J('live-foes.json');
const mods = { foes: foesData, moves: J('live-moves.json'), controls: J('live-controls.json') };
const DT = 1 / 60;
const MAX_T = 240;
const EPS = 1e-6;
const FIGHTS = +(process.env.FIGHTS ?? 40);

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

/**
 * Scripted players. 'idle' stands still and never commands (the creature heels and takes every
 * zone); 'fighter' commands its strongest ready move every 0.6 s, and after a lock waits 0.35 s and
 * steps sideways (or, 40% of the time, presses Space near the impact of a parryable zone);
 * 'early' fights like 'fighter' but presses Space 0.5 s before every parryable impact (a failed parry).
 */
function makePlayer(kind, rng) {
  const me = { x: 0, z: 0 };
  let plan = null, seen = -1, nextCmd = 0;
  return {
    me,
    decide(F) {
      const out = { command: null, parryAt: null, apprentice: { ...me } };
      if (kind === 'idle') return out;
      const t = F.time;
      const z = F.threat();
      if (z && z.id !== seen && z.locked) {
        seen = z.id;
        if (kind === 'early') plan = z.parryable ? { k: 'parry', at: z.impact - 0.5 } : null;
        else plan = z.parryable && rng() < 0.4 ? { k: 'parry', at: z.impact - 0.04 + (rng() - 0.5) * 0.1 } : { k: 'step', from: t + 0.35, until: t + 0.9, dir: rng() < 0.5 ? 1 : -1 };
      }
      if (plan?.k === 'parry' && t >= plan.at) { out.parryAt = t; plan = null; }
      if (plan?.k === 'step' && t >= plan.from) {
        if (t >= plan.until) plan = null;
        else { const dx = F.foe.at.x - me.x, dz = F.foe.at.z - me.z, l = Math.hypot(dx, dz) || 1; me.x += (-dz / l) * plan.dir * 3.6 * DT; me.z += (dx / l) * plan.dir * 3.6 * DT; }
      }
      if (t >= nextCmd && !F.ally.act) {
        nextCmd = t + 0.6;
        const v = F.view();
        const ready = v.moves.map((m, i) => i).filter((i) => v.moves[i].cool <= 0 && F.move(v.moves[i].id).power);
        if (ready.length) out.command = ready.sort((p, q) => F.move(v.moves[q].id).power - F.move(v.moves[p].id).power)[0];
      }
      out.apprentice = { ...me };
      return out;
    },
  };
}

/**
 * Plays one fight and records what the assertions need. opts: temperament, starter, player,
 * bond (set F.bond every step), allyBolts (throw a synthetic ally bolt at the foe every n s).
 */
function play({ temperament, starter = 'cinderlet', player = 'fighter', seed = 1, bond = null, allyBolts = 0, foe = live.foe, radii = {} }) {
  const rng = mulberry(seed);
  const F = new LiveFight({ roster, rules, live, ...mods, ally: roster.create(starter, live.allyLevel), foe: roster.create(foe, live.foeLevel), temperament, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng, radii });
  const P = makePlayer(player, mulberry(seed * 31 + 1));
  const R = { F, events: [], zones: new Map(), lock: new Map(), resolvedAt: new Map(), nan: false, leash: 0, overlapFoeLocks: 0, holds: [] };
  const orig = F.telegraph.bind(F);
  F.telegraph = (spec) => { const z = orig(spec); R.zones.set(z.id, z); return z; };
  let nextBolt = allyBolts;
  while (!F.over && F.time < MAX_T) {
    if (bond !== null) F.bond = bond;
    if (allyBolts && F.time >= nextBolt) {
      // A synthetic bolt from your creature straight at the foe (the moves agent builds the real ones).
      nextBolt = F.time + allyBolts;
      const a = F.ally.at, f = F.foe.at, l = Math.hypot(f.x - a.x, f.z - a.z) || 1;
      orig({ owner: 'ally', shape: 'bolt', x: a.x, z: a.z, r: 0.4, vx: ((f.x - a.x) / l) * 8, vz: ((f.z - a.z) / l) * 8, targets: ['foe'], impact: F.time + 2, lockAt: F.time, hitOnContact: true, pad: 'body', move: { type: 'neutral', power: 1 }, scale: 0 });
    }
    const evs = F.step(DT, P.decide(F));
    for (const e of evs) {
      R.events.push(e);
      if (e.type === 'lock' && e.side === 'foe') R.lock.set(e.id, e.t);
      if ((e.type === 'hit' || e.type === 'dodged') && e.zone !== undefined && !R.resolvedAt.has(e.zone)) R.resolvedAt.set(e.zone, e.t);
    }
    const ps = [F.foe.at, F.ally.at, ...F.zones.map((z) => z)];
    if (ps.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z))) R.nan = true;
    R.leash = Math.max(R.leash, Math.hypot(F.foe.at.x - F.centre.x, F.foe.at.z - F.centre.z));
    if (F.zones.filter((z) => z.owner === 'foe' && z.locked && !z.done && z.targets.includes('ally')).length > 1) R.overlapFoeLocks += 1;
  }
  R.result = F.over ?? 'timeout';
  return R;
}

const foeZonesOnAlly = (R) => [...R.zones.values()].filter((z) => z.owner === 'foe' && z.targets.includes('ally'));
const count = (R, type) => R.events.filter((e) => e.type === type).length;

// ---------------------------------------------------------------------------------------------
const lockBefore = live.foeAi.lockBefore;
const archetypes = { brawler: 'territorial', skirmisher: 'skittish', bulwark: 'docile' };
const runs = {};
for (const [arch, temp] of Object.entries(archetypes)) {
  runs[arch] = [];
  for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
    for (let i = 0; i < FIGHTS; i += 1) runs[arch].push(play({ temperament: temp, starter, seed: 1000 + i, player: i % 4 === 3 ? 'idle' : 'fighter' }));
  }
}
console.log(`Foe brains: ${FIGHTS} fights per archetype x starter (every 4th with an idle player), lockBefore ${lockBefore} s`);

for (const [arch, R] of Object.entries(runs)) {
  const shapes = new Set(R.flatMap((r) => foeZonesOnAlly(r).map((z) => z.shape)));
  check(`${arch}: throws >= 2 zone shapes`, shapes.size >= 2, [...shapes].join(', '));
  // Every zone on your creature locks >= lockBefore before its impact AND before it actually landed.
  let worst = Infinity, unlocked = 0, n = 0;
  for (const r of R) for (const z of foeZonesOnAlly(r)) {
    if (!r.resolvedAt.has(z.id)) continue; // still live when the fight ended
    n += 1;
    const lk = r.lock.get(z.id);
    if (lk === undefined) { unlocked += 1; continue; }
    // Landing: the impact, a bolt's first touch on a creature that holds still, and (unless the
    // creature leapt meanwhile, which may carry it into a bolt's path) the moment it actually landed.
    const leapt = r.events.some((e) => e.type === 'leap' && e.t >= lk && e.t <= r.resolvedAt.get(z.id));
    worst = Math.min(worst, z.impact - lk, z.contactAt === undefined ? Infinity : z.contactAt - lk, leapt ? Infinity : r.resolvedAt.get(z.id) - lk);
  }
  check(`${arch}: every zone on the creature locks >= lockBefore before it lands`, unlocked === 0 && worst >= lockBefore - 1e-3, `${n} zones, worst lead ${worst.toFixed(3)} s, never locked ${unlocked}`);
  check(`${arch}: one locked zone on the creature at a time`, R.every((r) => r.overlapFoeLocks === 0), `${R.reduce((s, r) => s + r.overlapFoeLocks, 0)} steps with two`);
  check(`${arch}: no NaN positions`, R.every((r) => !r.nan));
  const far = Math.max(...R.map((r) => r.leash));
  check(`${arch}: foe stays within the leash of the fight centre`, far <= live.leash + EPS, `furthest ${far.toFixed(2)} m of ${live.leash}`);
  const ended = R.filter((r) => r.result !== 'timeout').length;
  const longest = Math.max(...R.filter((r) => r.result !== 'timeout').map((r) => r.F.time));
  check(`${arch}: fights end`, ended === R.length, `${ended}/${R.length}, longest ${longest.toFixed(0)} s`);
  const enr = R.map((r) => count(r, 'enrage'));
  const below = R.filter((r) => r.F.foe.hp / r.F.foe.maxHp <= foesData.common.enrage.below);
  check(`${arch}: enrage fires exactly once when HP drops below the share, never above`, enr.every((k) => k <= 1) && below.every((r) => count(r, 'enrage') === 1) && R.filter((r) => count(r, 'enrage') === 0).every((r) => r.F.foe.hp / r.F.foe.maxHp > foesData.common.enrage.below) && below.length > 0, `${below.length} fights went below`);
  const enragedOnly = foesData[arch].strings.filter((s) => s.enraged).flatMap((s) => s.attacks);
  const extra = R.some((r) => { const e = r.events.find((x) => x.type === 'enrage'); return e && r.events.some((x) => x.type === 'windup' && x.side === 'foe' && x.t > e.t && x.attack && enragedOnly.includes(x.attack) && !foesData[arch].strings.filter((s) => !s.enraged).some((s) => s.attacks.includes(x.attack))); }) || enragedOnly.every((a) => foesData[arch].strings.filter((s) => !s.enraged).some((s) => s.attacks.includes(a)));
  check(`${arch}: enraged pattern is used after enrage`, extra);
  const windups = R.flatMap((r) => r.events.filter((e) => e.type === 'windup' && e.side === 'foe'));
  check(`${arch}: windup events carry id, name, ring, impactIn and shape`, windups.length > 0 && windups.every((e) => e.id && e.name && e.ring && Number.isFinite(e.ring.x) && Number.isFinite(e.ring.r) && e.impactIn > 0 && e.shape));
  check(`${arch}: brain states stay readable`, R.every((r) => typeof r.F.foe.ai.state === 'string'));
}

// Damage scale: base (damageVs or damage) x the attack's mult.
{
  const bad = Object.entries(runs).flatMap(([arch, R]) => R.flatMap((r) => foeZonesOnAlly(r).filter((z) => Math.abs(z.scale - (live.foeAi.damageVs?.[r.F.ally.m.speciesId] ?? live.foeAi.damage) * foesData[arch].attacks[z.attack].mult) > 1e-9)));
  check('damage scale = (damageVs[ally] ?? damage) x attack mult', bad.length === 0, `${bad.length} off`);
}
// Parryable unless a bolt or a strip.
{
  const bad = Object.values(runs).flatMap((R) => R.flatMap((r) => foeZonesOnAlly(r).filter((z) => z.parryable === (z.shape === 'bolt' || z.shape === 'strip'))));
  check('zones are parryable unless bolts or strips', bad.length === 0, `${bad.length} off`);
}

// Skirmisher: bolts travel, do not track after launch, and the foe can escape.
{
  const R = runs.skirmisher;
  check('skirmisher: escape can happen (result escaped)', R.some((r) => r.result === 'escaped'), `${R.filter((r) => r.result === 'escaped').length}/${R.length}`);
  const bolts = R.flatMap((r) => foeZonesOnAlly(r).filter((z) => z.shape === 'bolt' && z.launched));
  const straight = bolts.every((z) => Math.abs(Math.atan2(z.vx, z.vz) - z.dir) < 1e-9 && Math.hypot(z.vx, z.vz) > 0);
  check('skirmisher: bolts launch and fly straight along their locked aim', bolts.length > 0 && straight, `${bolts.length} bolts`);
  const close = R.flatMap((r) => foeZonesOnAlly(r).filter((z) => z.shape === 'bolt' && z.launchAt > (r.lock.get(z.id) ?? 0) + 1e-9));
  check('skirmisher: close-range bolts hold their launch back (lock lead still kept)', close.length > 0, `${close.length} held`);
  check('skirmisher: darts in (a dart ring was thrown)', R.some((r) => r.events.some((e) => e.type === 'windup' && e.attack === 'dart')));
}

// Brawler: charge lanes knock the apprentice down.
{
  const R = runs.brawler;
  const downs = R.reduce((s, r) => s + r.events.filter((e) => e.type === 'knockdown' && r.zones.get(e.zone)?.shape === 'strip').length, 0);
  check('brawler: a charge lane knocks the apprentice down', downs > 0, `${downs} knockdowns`);
  const strings = R.some((r) => { const w = r.events.filter((e) => e.type === 'windup' && e.side === 'foe').map((e) => e.attack).join(','); return w.includes('jab,smash') || w.includes('jab,jab,smash'); });
  check('brawler: throws strings ending in the heavy hit', strings);
  const dash = R.some((r) => r.events.some((e) => e.type === 'windup' && e.attack === 'charge'));
  check('brawler: charges from range', dash);
}

// Bulwark: guards.
{
  const R = runs.bulwark;
  const guards = R.flatMap((r) => r.events.filter((e) => e.type === 'guard'));
  check('bulwark: guards (def buff)', guards.length > 0 && R.some((r) => r.F.foe.buffs.some((b) => b.stat === 'def')), `${guards.length} guards: ${[...new Set(guards.map((g) => g.reason))].join(', ')}`);
  const early = [];
  for (let i = 0; i < 10; i += 1) early.push(play({ temperament: 'docile', starter: 'cinderlet', player: 'early', seed: 700 + i }));
  const parryGuards = early.flatMap((r) => r.events.filter((e) => e.type === 'guard' && e.reason === 'parry'));
  check('bulwark: guards after a failed (early) parry', parryGuards.length > 0, `${parryGuards.length} guards in ${early.length} fights`);
  const self = R.some((r) => foeZonesOnAlly(r).some((z) => z.shape === 'circle' && z.attack === 'slam'));
  check('bulwark: slams centred on itself', self);
}

// Read the player: an idle creature that stands in zones makes the next ones bigger.
{
  const r = play({ temperament: 'docile', player: 'idle', seed: 5 });
  const on = r.events.find((e) => e.type === 'read' && e.on);
  const grown = foeZonesOnAlly(r).some((z) => z.start > on?.t && z.r !== undefined && Math.abs(z.r - foesData.bulwark.attacks[z.attack].r * foesData.common.read.grow) < 1e-9);
  check('read the player: zones grow after the creature stood in them', !!on && grown, `read at ${on?.t} s`);
  const capped = Object.values(runs).flatMap((R) => R.flatMap((rr) => foeZonesOnAlly(rr).filter((z) => (z.shape === 'strip' ? z.width / 2 : z.shape === 'bolt' ? z.r : 0) > live.ally.leapDistance - rr.F.ally.rad - foesData.common.escapeMargin + 1e-9)));
  check('unparryable zones stay small enough for one leap', capped.length === 0);
}

// Body radii as the game passes them: a big foe and a big creature still fight (no stuck approach).
{
  for (const [arch, temp] of Object.entries(archetypes)) {
    const R = Array.from({ length: 10 }, (_, i) => play({ temperament: temp, seed: 900 + i, radii: { ally: 0.8, foe: 1.6 } }));
    const winds = R.map((r) => r.events.filter((e) => e.type === 'windup' && e.side === 'foe').length);
    const kinds = new Set(R.flatMap((r) => foeZonesOnAlly(r).map((z) => z.attack)));
    check(`${arch}: with radii 0.8 / 1.6 it still attacks and fights end`, R.every((r) => r.result !== 'timeout' && !r.nan) && Math.min(...winds) > 3 && kinds.size >= 2, `windups per fight min ${Math.min(...winds)}, attacks ${[...kinds].join(' ')}`);
  }
}

// Sidestep: the foe dodges some of your creature's bolts.
{
  let steps = 0, seen = 0;
  for (let i = 0; i < 12; i += 1) for (const t of ['territorial', 'skittish', 'docile']) {
    const r = play({ temperament: t, seed: 300 + i, allyBolts: 1.5 });
    steps += count(r, 'sidestep');
    seen += r.events.filter((e) => e.type === 'sidestep').length;
  }
  check('foes sometimes sidestep your creature\'s bolts', steps > 0, `${steps} sidesteps`);
}

// Determinism: same seed, same fight.
{
  const a = play({ temperament: 'skittish', seed: 77 }), b = play({ temperament: 'skittish', seed: 77 });
  check('fights are deterministic for a seed (F.rng only)', JSON.stringify(a.events) === JSON.stringify(b.events));
}

// Temperament null (and an unmapped one) plays 'basic': only tracking circles, no archetype events.
{
  for (const t of [null, 'grumpy']) {
    const r = play({ temperament: t, seed: 9 });
    const zs = foeZonesOnAlly(r);
    const basic = zs.length > 0 && zs.every((z) => z.shape === 'circle' && z.track === 'ally' && z.attack === undefined) && !r.events.some((e) => ['enrage', 'guard', 'flee', 'read', 'sidestep'].includes(e.type));
    check(`temperament ${t}: plays the basic brain`, basic && r.F.foe.ai.state !== undefined);
  }
}

// Will: barks before big zones, never before small ones.
{
  const W = foesData.will;
  let big = 0, barked = 0, small = 0, smallBarked = 0, late = 0;
  for (const R of Object.values(runs)) for (const r of R) {
    const barks = new Map(r.events.filter((e) => e.type === 'bark').map((e) => [e.zone, e.t]));
    for (const z of foeZonesOnAlly(r)) {
      const area = z.shape === 'circle' || z.shape === 'bolt' ? Math.PI * z.r * z.r : z.shape === 'cone' ? 0.5 * z.r * z.r * z.angle : z.length * z.width;
      const isBig = z.mult >= W.bark.mult || area >= W.bark.area;
      // Only zones that lived past the bark time count.
      if (!r.resolvedAt.has(z.id) || r.resolvedAt.get(z.id) < z.start + W.bark.delay) continue;
      if (isBig) { big += 1; if (barks.has(z.id)) { barked += 1; if (barks.get(z.id) > Math.max(z.start, z.lockAt - W.bark.beforeLock) + DT + 1e-3) late += 1; } } // event t is rounded to 1 ms
      else { small += 1; if (barks.has(z.id)) smallBarked += 1; }
    }
  }
  check('will: barks before every big foe zone, before its lock', big > 0 && barked === big && late === 0, `${barked}/${big} big barked, ${late} late`);
  check('will: no bark before small zones', smallBarked === 0, `${small} small`);
}

// Will: onHold leaps out by itself only at high Bond.
{
  const leaps = (bond) => { let n = 0, zones = 0, dodged = 0; for (let i = 0; i < 15; i += 1) for (const t of ['territorial', 'skittish', 'docile']) { const r = play({ temperament: t, player: 'idle', seed: 500 + i, bond }); n += count(r, 'leap'); zones += foeZonesOnAlly(r).length; dodged += r.events.filter((e) => e.type === 'dodged' && e.side === 'foe').length; } return { n, zones, dodged }; };
  const lo = leaps(0), mid = leaps(foesData.will.hold.bond - 0.01), hi = leaps(1);
  check('will: no leap of its own below the Bond threshold', lo.n === 0 && mid.n === 0, `bond 0: ${lo.n}, just under: ${mid.n}`);
  check('will: leaps out by itself at full Bond, and dodges more', hi.n > 0 && hi.dodged > lo.dodged, `bond 1: ${hi.n} leaps over ${hi.zones} zones, dodged ${hi.dodged} vs ${lo.dodged}`);
  // Direct call: a circle locked on the creature; the returned direction is a unit vector whose landing is clear.
  const F = new LiveFight({ roster, rules, live, ...mods, ally: roster.create('zephling', 5), foe: roster.create('bramblehog', 5), temperament: null, allyAt: { x: 0, z: 0 }, foeAt: { x: 5, z: 0 }, apprenticeAt: { x: -1, z: 0 }, rng: () => 0 });
  F.bond = 1;
  const z = F.telegraph({ owner: 'foe', shape: 'circle', x: 0, z: 0, r: 1.8, targets: ['ally'], impact: 1, lockAt: 0, pad: 0, move: { type: 'neutral', power: 40 }, scale: 1 });
  z.locked = true;
  F.time = z.lockAt + foesData.will.hold.react + 0.01;
  const dir = F.will.onHold(DT);
  const land = dir && { x: F.ally.at.x + dir.x * live.ally.leapDistance, z: F.ally.at.z + dir.z * live.ally.leapDistance };
  check('will: onHold returns a unit direction that lands clear of the zone', !!dir && Math.abs(Math.hypot(dir.x, dir.z) - 1) < 1e-9 && !contains(z, land, 0), dir ? `dir ${dir.x.toFixed(2)},${dir.z.toFixed(2)}` : 'null');
  F.bond = 0;
  check('will: onHold returns null at Bond 0', F.will.onHold(DT) === null);
}

const failed = results.filter((x) => !x).length;
console.log(failed ? `\n${failed} FAILED of ${results.length}` : `\nAll ${results.length} passed`);
process.exit(failed ? 1 : 0);

// Tests the live fight's foe brains and your creature's will (src/battle/live/foes.js, will.js,
// data/live-foes.json) in Node: plays fights against each archetype and each wild species (with its
// own temperament) with simple scripted players, and checks the rules every foe must keep so the
// player can always answer.
//   node scripts/test-live-foes.mjs              FIGHTS=40 per archetype x starter, SPECIES=12 per species x starter x player
import fs from 'fs';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';
import { contains } from '../src/battle/live/zones.js';
import { fairHeadings } from '../src/battle/live/foes.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const live = J('live.json');
const foesData = J('live-foes.json');
const spawns = J('spawns.json');
const mods = { foes: foesData, moves: J('live-moves.json'), controls: J('live-controls.json') };
// DT=30 (or 20) plays every fight at that frame rate (the game steps once per rendered frame).
const DT = 1 / +(process.env.FPS ?? 60);
const MAX_T = 240;
const EPS = 1e-6;
const FIGHTS = +(process.env.FIGHTS ?? 40);
const PER_SPECIES = +(process.env.SPECIES ?? 12);
const TELLS = ['crouch', 'rear', 'inhale', 'stomp', 'aim', 'dash', 'spin', 'guard'];
const STATE_TELLS = ['guard', 'flee', 'enrage', 'stagger'];

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

const liveOnAlly = (F) => F.zones.filter((z) => z.owner === 'foe' && !z.done && z.targets.includes('ally'));
const groupOf = (z) => (z.group !== undefined ? `g${z.group}` : `z${z.id}`);

/**
 * Scripted players. 'idle' stands still and never commands (the creature heels and takes every
 * zone); 'fighter' commands its strongest ready move every 0.6 s, and after a lock waits 0.35 s and
 * steps sideways (or, 40% of the time, presses Space near the impact of a parryable zone);
 * 'early' fights like 'fighter' but presses Space 0.5 s before every parryable impact (a failed parry);
 * 'oracle' fights like 'fighter' but answers every attack the moment it locks by stepping along a
 * heading fairHeadings() says is clear (it must then never be hit); 'parrier' presses Space
 * 0.04 s before every parryable zone's impact (every part of a pattern) and answers the rest like
 * the oracle; 'homer' fights like 'fighter' and walks back to where it started between attacks
 * (a player who stays with the fight).
 */
function makePlayer(kind, rng) {
  const me = { x: 0, z: 0 };
  let plan = null, seen = -1, nextCmd = 0, walk = null;
  const answered = new Set(), pressed = new Set();
  const O = { answered: 0, none: 0, down: 0 };
  return {
    me, O,
    decide(F) {
      const out = { command: null, parryAt: null, apprentice: { ...me } };
      if (kind === 'idle') return out;
      const t = F.time;
      if (kind === 'oracle' || kind === 'parrier') {
        for (const z of liveOnAlly(F)) {
          if (kind === 'parrier' && z.parryable) { if (!pressed.has(z.id) && t >= z.impact - 0.04) { pressed.add(z.id); out.parryAt = t; } continue; }
          if (!z.locked || answered.has(groupOf(z))) continue;
          answered.add(groupOf(z));
          if (F.app.downUntil > t) { O.down += 1; continue; }
          const dirs = fairHeadings(F, liveOnAlly(F), { margin: 0.05 });
          if (!dirs.length) { O.none += 1; continue; }
          O.answered += 1;
          walk = { dir: dirs[Math.floor(rng() * dirs.length)], until: t + 0.2 };
        }
        if (walk && t < walk.until) { me.x += walk.dir.x * 3.6 * DT; me.z += walk.dir.z * 3.6 * DT; } else walk = null;
      } else {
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
        if (kind === 'homer' && !plan && !F.threat()) { const l = Math.hypot(me.x, me.z); if (l > 0.3) { me.x -= (me.x / l) * 3.6 * DT; me.z -= (me.z / l) * 3.6 * DT; } }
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
 * bond (set F.bond every step), allyBolts (throw a synthetic ally bolt at the foe every n s), foe, radii.
 */
function play({ temperament, starter = 'cinderlet', player = 'fighter', seed = 1, bond = null, allyBolts = 0, foe = live.foe, radii = {}, maxT = MAX_T }) {
  const rng = mulberry(seed);
  const F = new LiveFight({ roster, rules, live, ...mods, ally: roster.create(starter, live.allyLevel), foe: roster.create(foe, live.foeLevel), temperament, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng, radii });
  const P = makePlayer(player, mulberry(seed * 31 + 1));
  const R = { F, P, kind: player, events: [], zones: new Map(), lock: new Map(), resolvedAt: new Map(), nan: false, leash: 0, mixedLocks: 0, fair: [], ghostBad: 0, ghostSteps: 0, laneThrough: [], stillRest: 0, stillRun: 0, roomOut: 0, roomMax: 0 };
  const orig = F.telegraph.bind(F);
  // The zone's area as it was thrown: will.js decides a bark then (a lane's length changes as it aims).
  F.telegraph = (spec) => { const z = orig(spec); R.zones.set(z.id, z); z.throwArea = zoneArea(z); return z; };
  const fairDone = new Set();
  const room = foesData[foesData.archetypes[temperament]]?.room;
  let nextBolt = allyBolts;
  while (!F.over && F.time < maxT) {
    if (bond !== null) F.bond = bond;
    if (allyBolts && F.time >= nextBolt) {
      // A synthetic bolt from your creature straight at the foe (the moves agent builds the real ones).
      nextBolt = F.time + allyBolts;
      const a = F.ally.at, f = F.foe.at, l = Math.hypot(f.x - a.x, f.z - a.z) || 1;
      orig({ owner: 'ally', shape: 'bolt', x: a.x, z: a.z, r: 0.4, vx: ((f.x - a.x) / l) * 8, vz: ((f.z - a.z) / l) * 8, targets: ['foe'], impact: F.time + 2, lockAt: F.time, hitOnContact: true, pad: 'body', move: { type: 'neutral', power: 1 }, scale: 0 });
    }
    const before = { ...F.foe.at };
    const stateBefore = F.foe.ai.state;
    const busy = !!F.ally.act && F.ally.act.phase !== 'approach';
    const centreBefore = Math.hypot(before.x - F.centre.x, before.z - F.centre.z);
    const evs = F.step(DT, P.decide(F));
    for (const e of evs) {
      R.events.push(e);
      if (e.type === 'lock' && e.side === 'foe') {
        R.lock.set(e.id, e.t);
        const z = R.zones.get(e.id);
        if (z?.targets.includes('ally') && !fairDone.has(groupOf(z)) && !F.over) {
          // The fairness invariant, from the creature's spot at the lock: some leap heading clears
          // every live foe zone on it (every part of this attack and anything else still out).
          fairDone.add(groupOf(z));
          const zs = liveOnAlly(F);
          const dirs = fairHeadings(F, zs, { margin: 0 });
          const d = Math.hypot(F.ally.at.x - F.foe.at.x, F.ally.at.z - F.foe.at.z) || 1;
          const u = { x: (F.ally.at.x - F.foe.at.x) / d, z: (F.ally.at.z - F.foe.at.z) / d };
          const sideways = dirs.some((h) => Math.abs(h.x * u.x + h.z * u.z) <= 0.5 + 1e-9);
          const sameStep = [...R.zones.values()].filter((y) => groupOf(y) === groupOf(z)).every((y) => y.done || y.locked);
          R.fair.push({ attack: z.attack ?? 'basic', pattern: z.pattern ?? null, clear: dirs.length, sideways, sameStep, parts: zs.length, why: dirs.length ? '' : `${zs.map((y) => `${y.attack} ${y.shape} r ${y.r.toFixed(2)}${y.angle ? ` angle ${((y.angle * 180) / Math.PI).toFixed(0)}` : ''} locked ${y.locked}`).join('; ')}, gap ${d.toFixed(2)}, clear ignoring the foe body ${fairHeadings(F, zs, { margin: 0, body: false }).length}, fitted ${F.foe.ai.fitted}` });
        }
      }
      if ((e.type === 'hit' || e.type === 'dodged') && e.zone !== undefined && !R.resolvedAt.has(e.zone)) {
        R.resolvedAt.set(e.zone, e.t);
        // A lane the foe runs down: at its impact the foe's body is inside the lane (it runs through).
        const z = R.zones.get(e.zone);
        if (z?.shape === 'strip' && foesData[foesData.archetypes[temperament]] && (F.foe.ai.attacks?.[z.attack]?.dashSpeed)) R.laneThrough.push(contains(z, F.foe.at, 1e-6));
      }
    }
    const ps = [F.foe.at, F.ally.at, ...F.zones.map((z) => z)];
    if (ps.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z))) R.nan = true;
    if (F.zones.some((z) => [z.r, z.dir, z.impact, z.length ?? 0, z.width ?? 0].some((v) => v !== undefined && !Number.isFinite(v)))) R.nan = true;
    R.leash = Math.max(R.leash, Math.hypot(F.foe.at.x - F.centre.x, F.foe.at.z - F.centre.z));
    const groups = new Set(F.zones.filter((z) => z.owner === 'foe' && z.locked && !z.done && z.targets.includes('ally')).map(groupOf));
    if (groups.size > 1) R.mixedLocks += 1;
    if (F.foe.ghost) { R.ghostSteps += 1; if (F.foe.ai.state !== 'charge') R.ghostBad += 1; }
    // Between strings (rest, creature not mid-hit): how long the foe stands still.
    const moved = Math.hypot(F.foe.at.x - before.x, F.foe.at.z - before.z);
    if (stateBefore === 'rest' && F.foe.ai.state === 'rest' && !busy) { R.stillRun = moved < 1e-4 ? R.stillRun + DT : 0; R.stillRest = Math.max(R.stillRest, R.stillRun); } else R.stillRun = 0;
    // Repositioning AWAY from your creature never carries the foe further out than max(room, where
    // it was) (closing in on a creature that went out there is following it, not dragging you).
    const centreAfter = Math.hypot(F.foe.at.x - F.centre.x, F.foe.at.z - F.centre.z);
    if (room && ['rest', 'retreat'].includes(stateBefore) && centreAfter > Math.max(room, centreBefore) + 1e-6 && (F.foe.at.x - before.x) * (F.ally.at.x - before.x) + (F.foe.at.z - before.z) * (F.ally.at.z - before.z) <= 0) R.roomOut += 1;
    if (stateBefore === 'rest') R.roomMax = Math.max(R.roomMax, centreAfter);
  }
  R.result = F.over ?? 'timeout';
  return R;
}

function zoneArea(z) { return z.shape === 'circle' || z.shape === 'bolt' ? Math.PI * z.r * z.r : z.shape === 'cone' ? 0.5 * z.r * z.r * z.angle : z.length * z.width; }
const foeZonesOnAlly = (R) => [...R.zones.values()].filter((z) => z.owner === 'foe' && z.targets.includes('ally'));
const count = (R, type) => R.events.filter((e) => e.type === type).length;
/** The data an archetype zone came from: its attack (archetype or species) and its part. */
function attackDef(arch, species, name) { return foesData[arch]?.attacks?.[name] ?? foesData.species?.[species]?.attacks?.[name]; }
const SPECIES = Object.keys(foesData.species).filter((k) => !k.startsWith('_'));
const temperOf = (sp) => Object.values(spawns.zones).flatMap((z) => z.entries).find((e) => e.species === sp)?.temperament;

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
console.log(`Foe brains: ${FIGHTS} fights per archetype x starter (every 4th with an idle player), foe ${live.foe}, lockBefore ${lockBefore} s`);

function lockLead(R) {
  let worst = Infinity, unlocked = 0, n = 0;
  for (const r of R) for (const z of foeZonesOnAlly(r)) {
    if (!r.resolvedAt.has(z.id)) continue; // still live when the fight ended (or dropped by the fit)
    n += 1;
    const lk = r.lock.get(z.id);
    if (lk === undefined) { unlocked += 1; continue; }
    // Landing: the impact, a bolt's first touch on a creature that holds still, and (unless the
    // creature leapt meanwhile, which may carry it into a bolt's path) the moment it actually landed.
    const leapt = r.events.some((e) => e.type === 'leap' && e.t >= lk && e.t <= r.resolvedAt.get(z.id));
    worst = Math.min(worst, z.impact - lk, z.contactAt === undefined ? Infinity : z.contactAt - lk, leapt ? Infinity : r.resolvedAt.get(z.id) - lk);
  }
  return { worst, unlocked, n, ok: unlocked === 0 && worst >= lockBefore - 1e-3 };
}

for (const [arch, R] of Object.entries(runs)) {
  const shapes = new Set(R.flatMap((r) => foeZonesOnAlly(r).map((z) => z.shape)));
  check(`${arch}: throws >= 2 zone shapes`, shapes.size >= 2, [...shapes].join(', '));
  // Every zone on your creature locks >= lockBefore before its impact AND before it actually landed.
  const L = lockLead(R);
  check(`${arch}: every zone on the creature locks >= lockBefore before it lands`, L.ok, `${L.n} zones, worst lead ${L.worst.toFixed(3)} s, never locked ${L.unlocked}`);
  check(`${arch}: locked zones on the creature always belong to ONE attack`, R.every((r) => r.mixedLocks === 0), `${R.reduce((s, r) => s + r.mixedLocks, 0)} steps with two`);
  check(`${arch}: no NaN positions or zone geometry`, R.every((r) => !r.nan));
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
  check(`${arch}: windup events carry id, name, ring, impactIn, shape and zones`, windups.length > 0 && windups.every((e) => e.id && e.name && e.ring && Number.isFinite(e.ring.x) && Number.isFinite(e.ring.r) && e.impactIn > 0 && e.shape && e.zones?.length >= 1));
  check(`${arch}: brain states stay readable`, R.every((r) => typeof r.F.foe.ai.state === 'string'));
  const fd = R.flatMap((r) => r.fair);
  check(`${arch}: every attack locks all its zones on one step, with a clear leap heading`, fd.length > 0 && fd.every((x) => x.clear > 0 && x.sameStep), `${fd.length} locks, fewest clear headings ${Math.min(...fd.map((x) => x.clear))} of ${foesData.common.fair.headings}`);
}

// Damage scale: base (damageVs or damage) x the attack's mult x the part's mult.
{
  const bad = Object.entries(runs).flatMap(([arch, R]) => R.flatMap((r) => foeZonesOnAlly(r).filter((z) => {
    const atk = attackDef(arch, r.F.foe.m.speciesId, z.attack);
    const part = atk.parts ? atk.parts[z.part] : atk;
    return Math.abs(z.scale - (live.foeAi.damageVs?.[r.F.ally.m.speciesId] ?? live.foeAi.damage) * atk.mult * (part.mult ?? 1)) > 1e-9;
  })));
  check('damage scale = (damageVs[ally] ?? damage) x attack mult x part mult', bad.length === 0, `${bad.length} off`);
}

// ---------------------------------------------------------------------------------------------
// Every wild species, with its own temperament (spawns.json), against each starter.
const specRuns = {};
for (const sp of SPECIES) {
  const temp = temperOf(sp);
  specRuns[sp] = [];
  for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
    for (const player of ['fighter', 'idle', 'oracle', 'parrier']) {
      for (let i = 0; i < PER_SPECIES; i += 1) specRuns[sp].push(play({ temperament: temp, starter, player, foe: sp, seed: 4000 + i, maxT: player === 'fighter' ? MAX_T : 90 }));
    }
  }
}
const allRuns = [...Object.values(runs).flat(), ...Object.values(specRuns).flat()];
console.log(`\nSpecies: ${PER_SPECIES} fights per species x starter x player (fighter, idle, oracle, parrier; non-fighters capped at 90 s), ${allRuns.length} fights in all`);

console.log('species      temperament  archetype   signature          pattern  thrown  move (type)              fits  sideways');
for (const sp of SPECIES) {
  const R = specRuns[sp];
  const temp = temperOf(sp);
  const arch = foesData.archetypes[temp];
  const names = Object.keys(foesData.species[sp].attacks);
  const sigWind = R.flatMap((r) => r.events.filter((e) => e.type === 'windup' && e.side === 'foe' && names.includes(e.attack)));
  const thrown = names.every((n) => sigWind.some((e) => e.attack === n && e.signature));
  const zs = R.flatMap((r) => foeZonesOnAlly(r).filter((z) => names.includes(z.attack)));
  const types = [...new Set(zs.map((z) => `${z.move.id} (${z.move.type})`))];
  const own = roster.species(sp).type;
  const ownKit = (live.kits[sp] ?? roster.create(sp, live.foeLevel).moves).some((id) => roster.move(id).type === own && roster.move(id).power);
  const fd = R.flatMap((r) => r.fair.filter((x) => names.includes(x.attack)));
  const fitted = R.reduce((s, r) => s + r.F.foe.ai.fitted, 0), dropped = R.reduce((s, r) => s + r.F.foe.ai.dropped, 0);
  const pats = [...new Set(zs.map((z) => z.pattern))].join('/');
  console.log(`${sp.padEnd(12)} ${temp.padEnd(12)} ${arch.padEnd(11)} ${names.join('+').padEnd(18)} ${pats.padEnd(8)} ${String(sigWind.length).padStart(6)}  ${types.join(', ').padEnd(24)} ${fitted}/${dropped}  ${Math.round((100 * fd.filter((x) => x.sideways).length) / Math.max(1, fd.length))}%`);
  check(`${sp}: its signature (${names.join(', ')}) is thrown, as a signature`, thrown, `${sigWind.length} windups`);
  check(`${sp}: signature takes its type from the species' own kit (${own})`, zs.length > 0 && zs.every((z) => !ownKit || z.move.type === own), types.join(', '));
  check(`${sp}: no NaN, fights end`, R.every((r) => !r.nan) && R.filter((r) => r.P && r.result === 'timeout' && r.F.time >= MAX_T - 1).length === 0);
  check(`${sp}: signature telegraphs are longer than its archetype's plain attacks`, names.every((n) => foesData.species[sp].attacks[n].telegraph[0] > Math.min(...Object.values(foesData[arch].attacks).map((x) => x.telegraph[0]))));
}

// Lock lead for every zone of every species (fan bolts, lobs, rings, lanes...).
{
  const L = lockLead(allRuns);
  check('every zone of every species locks >= lockBefore before it lands', L.ok, `${L.n} zones, worst lead ${L.worst.toFixed(3)} s, never locked ${L.unlocked}`);
}

// The fit: an oversized pattern is shrunk, loses its later zones, and still leaves a clear leap.
{
  const big = JSON.parse(JSON.stringify(foesData));
  big.species.bramblehog.attacks['thorn-ripple'].parts.forEach((p) => { p.r *= 3; });
  big.species.bramblehog.strings[0].weight = 1000;
  const R = Array.from({ length: 6 }, (_, i) => {
    const F = new LiveFight({ roster, rules, live, ...mods, foes: big, ally: roster.create('cinderlet', live.allyLevel), foe: roster.create('bramblehog', live.foeLevel), temperament: 'territorial', allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng: mulberry(8000 + i) });
    let unfair = 0, nan = false, locks = 0, winds = 0;
    while (!F.over && F.time < 60) {
      for (const e of F.step(DT, { apprentice: { x: 0, z: 0 }, command: null, parryAt: null })) {
        if (e.type === 'windup' && e.side === 'foe') winds += 1;
        if (e.type === 'lock' && e.side === 'foe' && !F.over) { locks += 1; if (!fairHeadings(F, liveOnAlly(F), { margin: 0 }).length) unfair += 1; }
      }
      if (![F.foe.at.x, F.foe.at.z, ...F.zones.map((z) => z.r)].every(Number.isFinite)) nan = true;
    }
    return { F, unfair, nan, locks, winds };
  });
  const fitted = R.reduce((s, r) => s + r.F.foe.ai.fitted, 0), dropped = R.reduce((s, r) => s + r.F.foe.ai.dropped, 0);
  check('fit: an oversized ripple is shrunk and loses zones, stays fair, and the foe keeps attacking until the fight ends', fitted > 0 && dropped > 0 && R.every((r) => r.unfair === 0 && !r.nan && r.winds >= 2 && (r.F.over || r.winds > 3)), `${fitted} fitted, ${dropped} zones dropped, ${R.reduce((s, r) => s + r.locks, 0)} locks, ${R.reduce((s, r) => s + r.unfair, 0)} unfair, windups ${R.map((r) => r.winds).join('/')}, results ${R.map((r) => r.F.over ?? 'running').join('/')}`);
}

// The fairness invariant over every fight played here.
{
  const fd = allRuns.flatMap((r) => r.fair);
  const byPattern = {};
  for (const x of fd) { const k = x.pattern ?? (x.attack === 'basic' ? 'basic' : 'single'); byPattern[k] ??= { n: 0, min: Infinity, side: 0, parts: 0 }; const b = byPattern[k]; b.n += 1; b.min = Math.min(b.min, x.clear); b.side += x.sideways ? 1 : 0; b.parts = Math.max(b.parts, x.parts); }
  console.log('\nFairness at every lock (12 headings, leap', live.ally.leapDistance, 'm, not through the foe): pattern  locks  fewest clear  a sideways heading clear  most zones');
  for (const [k, b] of Object.entries(byPattern)) console.log(`  ${k.padEnd(8)} ${String(b.n).padStart(6)}  ${String(b.min).padStart(4)}  ${String(Math.round((100 * b.side) / b.n)).padStart(4)}%  ${b.parts}`);
  check('fairness: at every lock some leap heading clears every live zone on the creature', fd.length > 1000 && fd.every((x) => x.clear > 0), `${fd.length} locks in ${allRuns.length} fights, ${fd.filter((x) => !x.clear).length} without`);
  check('fairness: every part of an attack locks on the same step', fd.every((x) => x.sameStep));
  check('patterns have at most 3 zones (live-fx.json pool draws 8)', SPECIES.every((sp) => Object.values(foesData.species[sp].attacks).every((a) => (a.parts ?? [a]).length <= 3)));
  for (const p of ['fan', 'line', 'lane']) check(`fairness: a sideways leap clears the ${p} (readable answer) >= 90% of the time`, byPattern[p] && byPattern[p].side / byPattern[p].n >= 0.9, byPattern[p] ? `${Math.round((100 * byPattern[p].side) / byPattern[p].n)}%` : 'none');
  const R = allRuns.filter((r) => r.P.O.answered + r.P.O.none > 0);
  const none = R.reduce((s, r) => s + r.P.O.none, 0), ans = R.reduce((s, r) => s + r.P.O.answered, 0), down = R.reduce((s, r) => s + r.P.O.down, 0);
  // The oracle's answer against the real core: leaping along a clear heading is never hit.
  const answering = SPECIES.flatMap((sp) => specRuns[sp]).filter((r) => r.kind === 'oracle' || r.kind === 'parrier');
  const clean = answering.filter((r) => r.P.O.down === 0);
  const unparryHits = clean.reduce((s, r) => s + r.events.filter((e) => e.type === 'hit' && e.side === 'foe' && !r.zones.get(e.zone)?.parryable).length, 0);
  check('oracle + parrier: leaping along a clear heading is never hit by an unparryable zone (real core)', none === 0 && unparryHits === 0, `${ans} answers, ${none} with no clear heading, ${down} skipped while knocked down, ${unparryHits} hits`);
  const pure = clean.filter((r) => r.kind === 'oracle');
  const pureHits = pure.reduce((s, r) => s + r.events.filter((e) => e.type === 'hit' && e.side === 'foe').length, 0);
  check('oracle: leaping along a clear heading is never hit at all (parryable zones too)', pureHits === 0, `${pure.length} oracle fights, ${pureHits} hits`);
}

// Tells: every foe windup (every brain) carries one of the pose tells; state changes emit a tell.
{
  const basicRuns = [null, 'grumpy'].flatMap((t) => [1, 2, 3].map((s) => play({ temperament: t, seed: s })));
  const all = [...allRuns, ...basicRuns];
  const winds = all.flatMap((r) => r.events.filter((e) => e.type === 'windup' && e.side === 'foe'));
  check('every foe windup carries a tell from the allowed list', winds.length > 0 && winds.every((e) => TELLS.includes(e.tell)), [...new Set(winds.map((e) => e.tell))].join(' '));
  const tells = all.flatMap((r) => r.events.filter((e) => e.type === 'tell'));
  check('state tells are guard / flee / enrage / stagger, all of them seen', tells.every((e) => e.side === 'foe' && STATE_TELLS.includes(e.tell)) && STATE_TELLS.every((t) => tells.some((e) => e.tell === t)), STATE_TELLS.map((t) => `${t} ${tells.filter((e) => e.tell === t).length}`).join(', '));
  const paired = all.every((r) => STATE_TELLS.every((t) => r.events.filter((e) => e.type === t).every((e) => r.events.some((x) => x.type === 'tell' && x.tell === t && x.t === e.t))));
  check('each guard / flee / enrage / stagger event has its tell on the same step', paired);
}

// Ghost: only while running down a lane; the run passes through the lane as it lands.
{
  const steps = allRuns.reduce((s, r) => s + r.ghostSteps, 0), bad = allRuns.reduce((s, r) => s + r.ghostBad, 0);
  check('ghost is set only while dashing (state charge), and is used', steps > 0 && bad === 0, `${steps} ghost steps, ${bad} outside a charge`);
  const lanes = allRuns.flatMap((r) => r.laneThrough);
  check('a dashing foe is inside its lane at the impact (it runs through, not after)', lanes.length > 0 && lanes.filter(Boolean).length / lanes.length >= 0.95, `${lanes.filter(Boolean).length}/${lanes.length}`);
  const dashes = allRuns.flatMap((r) => r.events.filter((e) => e.type === 'dash').map((e) => ({ t: e.t, z: r.zones.get(e.zone) })));
  check('the dash starts before its lane lands and after it locks', dashes.length > 0 && dashes.every((d) => d.t <= d.z.impact + 1e-3 && d.t >= d.z.lockAt - 1e-3), `${dashes.length} dashes${dashes.filter((d) => !(d.t <= d.z.impact + 1e-3 && d.t >= d.z.lockAt - 1e-3)).slice(0, 3).map((d) => `; off: dash ${d.t} lock ${d.z.lockAt.toFixed(3)} impact ${d.z.impact.toFixed(3)} ${d.z.attack}`).join('')}`);
  const endGhost = allRuns.filter((r) => r.F.foe.ghost && r.F.foe.ai.state !== 'charge').length;
  check('no fight ends with a stale ghost', endGhost === 0);
}

// Movement between strings.
{
  for (const [arch, temp] of Object.entries(archetypes)) {
    const R = [...runs[arch], ...SPECIES.filter((sp) => foesData.archetypes[temperOf(sp)] === arch).flatMap((sp) => specRuns[sp])];
    const still = Math.max(...R.map((r) => r.stillRest));
    check(`${arch}: never stands still between strings (longest still stretch at rest ${still.toFixed(2)} s)`, still <= 0.25);
    void temp;
  }
  check('brawler: feints between strings', runs.brawler.some((r) => count(r, 'feint') > 0), `${runs.brawler.reduce((s, r) => s + count(r, 'feint'), 0)} feints`);
  check('skirmisher: hops back and sideways', runs.skirmisher.some((r) => count(r, 'hop') > 0), `${runs.skirmisher.reduce((s, r) => s + count(r, 'hop'), 0)} hops`);
  const out = allRuns.reduce((s, r) => s + r.roomOut, 0);
  check('repositioning never carries a foe beyond max(room, where it was) from the fight centre', out === 0, `${out} steps`);
  // A player who stays with the fight is never dragged out to the leash by a kiting foe.
  const kite = ['thistlewisp', 'rillfin', 'glowcap'].flatMap((sp) => ['cinderlet', 'tuskit', 'zephling'].flatMap((st) => Array.from({ length: 8 }, (_, i) => play({ temperament: temperOf(sp), foe: sp, starter: st, player: 'homer', seed: 6000 + i }))));
  const fled = kite.filter((r) => r.result === 'fled').length;
  const restFar = Math.max(...kite.map((r) => r.roomMax));
  check('skirmishers vs a player who stays near: no fight ends fled, foe rests within its room', fled === 0 && restFar <= foesData.skirmisher.room + 2, `${fled}/${kite.length} fled, furthest at rest ${restFar.toFixed(1)} m (room ${foesData.skirmisher.room})`);
  check('every species fight against a homer ends', kite.every((r) => r.result !== 'timeout' && !r.nan));
}

// Signature payoff: whiff when every zone is leapt clear, exposed after a perfect parry.
{
  const whiff = allRuns.reduce((s, r) => s + count(r, 'whiff'), 0), exposed = allRuns.reduce((s, r) => s + count(r, 'exposed'), 0);
  check('signatures whiff (longer recovery) when leapt clear, and are exposed when parried perfectly', whiff > 0 && exposed > 0, `${whiff} whiffs, ${exposed} exposed`);
  const ok = allRuns.every((r) => r.events.filter((e) => e.type === 'exposed').every((e) => r.events.some((x) => x.type === 'stagger' && x.t === e.t && x.seconds > live.foeAi.stagger)));
  check('an exposed signature also staggers longer', ok);
}

// Parryable unless a bolt or a strip.
{
  const bad = allRuns.flatMap((r) => foeZonesOnAlly(r).filter((z) => z.parryable === (z.shape === 'bolt' || z.shape === 'strip')));
  check('zones are parryable unless bolts or strips', bad.length === 0, `${bad.length} off`);
}

// Skirmisher: bolts travel, do not track after launch, and the foe can escape.
{
  const R = runs.skirmisher;
  check('skirmisher: escape can happen (result escaped)', R.some((r) => r.result === 'escaped'), `${R.filter((r) => r.result === 'escaped').length}/${R.length}`);
  const bolts = allRuns.flatMap((r) => foeZonesOnAlly(r).filter((z) => z.shape === 'bolt' && z.launched));
  const straight = bolts.every((z) => Math.abs(Math.atan2(z.vx, z.vz) - z.dir) < 1e-9 && Math.hypot(z.vx, z.vz) > 0);
  check('bolts launch and fly straight along their locked aim', bolts.length > 0 && straight, `${bolts.length} bolts`);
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

// Read the player: an idle creature that stands in zones makes the next single attacks bigger.
{
  const r = play({ temperament: 'docile', player: 'idle', seed: 5 });
  const on = r.events.find((e) => e.type === 'read' && e.on);
  const grown = foeZonesOnAlly(r).some((z) => z.start > on?.t && foesData.bulwark.attacks[z.attack] && z.r !== undefined && Math.abs(z.r - foesData.bulwark.attacks[z.attack].r * foesData.common.read.grow) < 1e-9);
  check('read the player: zones grow after the creature stood in them', !!on && grown, `read at ${on?.t} s`);
  const capped = allRuns.flatMap((rr) => foeZonesOnAlly(rr).filter((z) => (z.shape === 'strip' ? z.width / 2 : z.shape === 'bolt' ? z.r : 0) > live.ally.leapDistance - rr.F.ally.rad - foesData.common.escapeMargin + 1e-9));
  check('unparryable zones stay small enough for one leap', capped.length === 0);
}

// Body radii as the game passes them: a big foe and a big creature still fight (no stuck approach).
{
  for (const [arch, temp] of Object.entries(archetypes)) {
    const R = Array.from({ length: 10 }, (_, i) => play({ temperament: temp, seed: 900 + i, radii: { ally: 0.8, foe: 1.6 } }));
    const winds = R.map((r) => r.events.filter((e) => e.type === 'windup' && e.side === 'foe').length);
    const kinds = new Set(R.flatMap((r) => foeZonesOnAlly(r).map((z) => z.attack)));
    const fd = R.flatMap((r) => r.fair);
    check(`${arch}: with radii 0.8 / 1.6 it still attacks (>= 1 windup per 10 s), stays fair and fights end`, R.every((r) => r.result !== 'timeout' && !r.nan) && R.every((r, i) => winds[i] / r.F.time >= 0.1) && kinds.size >= 2 && fd.every((x) => x.clear > 0), `windups per fight min ${Math.min(...winds)} (${R.map((r) => r.result + ' ' + r.F.time.toFixed(0) + 's').join(', ')}), attacks ${[...kinds].join(' ')}, unfair ${fd.filter((x) => !x.clear).map((x) => x.attack).join(' ') || 'none'}`);
  }
  const big = SPECIES.flatMap((sp) => Array.from({ length: 4 }, (_, i) => play({ temperament: temperOf(sp), foe: sp, seed: 950 + i, radii: { ally: 0.8, foe: 1.6 } })));
  const fd = big.flatMap((r) => r.fair);
  check('every species with radii 0.8 / 1.6: fair at every lock, no NaN, fights end', big.every((r) => r.result !== 'timeout' && !r.nan) && fd.every((x) => x.clear > 0), `${fd.length} locks, unfair: ${fd.filter((x) => !x.clear).map((x) => x.why).join(' | ') || 'none'}, results ${[...new Set(big.map((r) => r.result))].join(' ')}`);
}

// Sidestep: the foe dodges some of your creature's bolts.
{
  let steps = 0;
  for (let i = 0; i < 12; i += 1) for (const t of ['territorial', 'skittish', 'docile']) steps += count(play({ temperament: t, seed: 300 + i, allyBolts: 1.5 }), 'sidestep');
  check('foes sometimes sidestep your creature\'s bolts', steps > 0, `${steps} sidesteps`);
}

// Determinism: same seed, same fight.
{
  for (const [t, sp] of [['skittish', live.foe], ['aggressive', 'cragmaw'], ['playful', 'rillfin']]) {
    const a = play({ temperament: t, seed: 77, foe: sp }), b = play({ temperament: t, seed: 77, foe: sp });
    check(`fights are deterministic for a seed (F.rng only): ${sp} ${t}`, JSON.stringify(a.events) === JSON.stringify(b.events));
  }
}

// Temperament null (and an unmapped one) plays 'basic': only tracking circles, no archetype events.
{
  for (const t of [null, 'grumpy']) {
    const r = play({ temperament: t, seed: 9 });
    const zs = foeZonesOnAlly(r);
    const basic = zs.length > 0 && zs.every((z) => z.shape === 'circle' && z.track === 'ally' && z.attack === undefined && z.group === undefined) && !r.events.some((e) => ['enrage', 'guard', 'flee', 'read', 'sidestep', 'feint', 'hop', 'dash', 'whiff', 'exposed'].includes(e.type));
    check(`temperament ${t}: plays the basic brain`, basic && r.F.foe.ai.state !== undefined);
  }
}

// Will: barks once per attack before big ones (and every signature), never before small ones.
{
  const W = foesData.will;
  let big = 0, barked = 0, small = 0, smallBarked = 0, late = 0, follow = 0, sig = 0, sigBarked = 0;
  for (const r of allRuns) {
    const barks = new Map(r.events.filter((e) => e.type === 'bark').map((e) => [e.zone, e.t]));
    for (const z of foeZonesOnAlly(r)) {
      if (z.group !== undefined && !z.lead) { if (barks.has(z.id)) follow += 1; continue; }
      const area = z.throwArea;
      const isBig = (W.bark.signatures && z.signature) || z.mult >= W.bark.mult || area >= W.bark.area;
      // Only zones that lived past the bark time count.
      if (!r.resolvedAt.has(z.id) || r.resolvedAt.get(z.id) < z.start + W.bark.delay) continue;
      if (z.signature) { sig += 1; if (barks.has(z.id)) sigBarked += 1; }
      if (isBig) { big += 1; if (barks.has(z.id)) { barked += 1; if (barks.get(z.id) > Math.max(z.start, z.lockAt - W.bark.beforeLock) + DT + 1e-3) late += 1; } } // event t is rounded to 1 ms
      else { small += 1; if (barks.has(z.id)) smallBarked += 1; }
    }
  }
  check('will: barks before every big foe attack, before its lock', big > 0 && barked === big && late === 0, `${barked}/${big} big barked, ${late} late`);
  check('will: barks before every signature attack', sig > 0 && sigBarked === sig, `${sigBarked}/${sig}`);
  check('will: one bark per attack (never for a pattern\'s later zones)', follow === 0, `${follow} extra`);
  check('will: no bark before small attacks', smallBarked === 0, `${small} small`);
}

// Will: onHold leaps out by itself only at high Bond.
{
  const leaps = (bond) => { let n = 0, zones = 0, dodged = 0; for (let i = 0; i < 15; i += 1) for (const [t, sp] of [['territorial', live.foe], ['skittish', live.foe], ['docile', live.foe], ['shy', 'glowcap'], ['aggressive', 'hollowmoth']]) { const r = play({ temperament: t, foe: sp, player: 'idle', seed: 500 + i, bond, maxT: 90 }); n += count(r, 'leap'); zones += foeZonesOnAlly(r).length; dodged += r.events.filter((e) => e.type === 'dodged' && e.side === 'foe').length; } return { n, zones, dodged }; };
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
  // A pattern: the creature is clear of the first zone but not the second; it still moves, to a spot clear of both.
  const g = { group: 99, lead: false };
  const z2 = F.telegraph({ owner: 'foe', shape: 'circle', x: 0, z: 0, r: 2.3, targets: ['ally'], impact: 1.3, lockAt: 0, pad: 0, move: { type: 'neutral', power: 40 }, scale: 1, ...g });
  const z3 = F.telegraph({ owner: 'foe', shape: 'circle', x: 9, z: 9, r: 1, targets: ['ally'], impact: 0.9, lockAt: 0, pad: 0, move: { type: 'neutral', power: 40 }, scale: 1, group: 99, lead: true });
  z.done = true; z2.locked = true; z3.locked = true;
  const dir2 = F.will.onHold(DT);
  const land2 = dir2 && { x: dir2.x * live.ally.leapDistance, z: dir2.z * live.ally.leapDistance };
  check('will: onHold answers a whole pattern (moves when any part would catch it)', !!dir2 && !contains(z2, land2, 0) && !contains(z3, land2, 0));
  F.bond = 0;
  check('will: onHold returns null at Bond 0', F.will.onHold(DT) === null);
}

const failed = results.filter((x) => !x).length;
console.log(failed ? `\n${failed} FAILED of ${results.length}` : `\nAll ${results.length} passed`);
process.exit(failed ? 1 : 0);

// Whole-roster balance check: node scripts/sim-roster.mjs
// Complements sim-battles.mjs (starters vs the wild zones, and the Guardian) with every species:
//  1. data sanity: moves, surges, types, evolution targets and levels;
//  2. stat curve: base stat totals by stage, and each evolution's growth;
//  3. branch fairness: the two mid forms of a line (and their finals) against each other;
//  4. a round-robin of every catchable species at one level, flagging outliers inside a stage;
//  5. the type chart: how many types each type hits hard and resists.
// Targets: a branch pair 35-65%; inside a stage, no species above 75% or below 25% overall.
import { readFileSync } from 'node:fs';
import { Roster } from '../src/game/monster.js';
import { Battle } from '../src/battle/engine.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
const designs = { ...load('creatures').species, ...load('creatures-wild').species };
const stats = load('species-stats');
const moves = load('moves');
const types = load('types');
const evolution = load('evolution');
const guardian = load('guardian');   // the boss fights at ITS level, not the player's
const rules = load('battle');
const roster = new Roster({ designs, stats, moves, types, progression: load('progression'), evolution });

const FIGHTS = 120;
const LEVEL = 20;
const problems = [];
const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(7);
/**
 * One fight, then the same fight with the sides swapped, counting `a`'s wins out of two. The
 * player side picks its best move while the foe runs the engine's own AI, so a single-direction
 * result measured who got to be the player (it read 99% for a species its opponent hard-counters).
 */
function duel(a, b, level) {
  const first = fight(a, b, level);
  const second = fight(b, a, level);
  return { wins: (first.won ? 1 : 0) + (second.won ? 0 : 1), turns: [first.turns, second.turns] };
}

function fight(a, b, level, foeLevel = level) {
  const battle = new Battle({ roster, rules, party: [roster.create(a, level)], foes: [roster.create(b, foeLevel)], rng, cards: 0, wild: true, canFlee: false });
  const drive = (gen) => {
    let step = gen.next();
    while (!step.done) {
      const ev = step.value;
      step = gen.next(ev.type === 'timing' ? (rng() < 0.5 ? 'resonant' : 'plain') : ev.type === 'choose-replacement' ? ev.options[0].index : undefined);
    }
  };
  drive(battle.start());
  while (!battle.over && battle.turns < 60) {
    const o = battle.options();
    const best = [...o.moves].sort((x, y) => y.power * y.multiplier - x.power * x.multiplier)[0];
    drive(battle.turn({ kind: 'move', moveId: (rng() < 0.8 ? best : o.moves[Math.floor(rng() * o.moves.length)]).id }));
  }
  return { won: battle.result === 'win', turns: battle.turns };
}

const ids = Object.keys(stats).filter((k) => !k.startsWith('_'));
const stageOf = (id) => designs[id]?.stage ?? (['cinderlet', 'tuskit', 'zephling'].includes(id) ? 1 : 0);   // 0 = wild
const bst = (id) => ['hp', 'atk', 'def', 'spd'].reduce((s, k) => s + stats[id][k], 0);

// --- 1. data sanity ----------------------------------------------------------------------------
console.log('1. Data sanity');
for (const id of ids) {
  if (!designs[id]) problems.push(`${id}: stats but no design`);
  if (!types[designs[id]?.type]) problems.push(`${id}: unknown type ${designs[id]?.type}`);
  for (const [, m] of stats[id].learnset) if (!moves[m]) problems.push(`${id}: learnset move ${m} missing`);
  if (stats[id].surge && !moves[stats[id].surge]) problems.push(`${id}: surge ${stats[id].surge} missing`);
  if (!stats[id].learnset.some(([l]) => l <= 1)) problems.push(`${id}: knows no move at level 1`);
}
for (const [from, e] of Object.entries(evolution)) {
  if (from.startsWith('_')) continue;
  for (const b of e.branches) {
    if (!stats[b.to] || !designs[b.to]) problems.push(`evolution ${from} -> ${b.to}: target missing`);
    const prev = Object.entries(evolution).find(([, x]) => x.branches?.some((y) => y.to === from));
    if (prev && prev[1].level >= e.level) problems.push(`evolution ${from}: level ${e.level} not above the previous stage's ${prev[1].level}`);
  }
}
for (const id of ids) if (designs[id]?.model && !designs[id].authoring) problems.push(`${id}: model without authoring note`);
console.log(`   ${ids.length} species, ${Object.keys(moves).length - 1} moves checked`);

// --- 2. stat curve -------------------------------------------------------------------------------
console.log('\n2. Base stat totals (hp+atk+def+spd)');
for (const [name, st] of [['wild', 0], ['starter', 1], ['mid', 2], ['final', 3]]) {
  const group = ids.filter((id) => stageOf(id) === st && id !== 'vaelgrim');
  console.log(`   ${name.padEnd(8)} ${group.map((id) => `${id} ${bst(id)}`).join(', ')}`);
}
for (const [from, e] of Object.entries(evolution)) {
  if (from.startsWith('_')) continue;
  for (const b of e.branches) {
    const g = bst(b.to) / bst(from);
    console.log(`   ${from} -> ${b.to}: x${g.toFixed(2)}`);
    if (g < 1.1 || g > 1.6) problems.push(`${from} -> ${b.to}: stat growth x${g.toFixed(2)} (want 1.1-1.6)`);
  }
}

// --- 3. branch fairness --------------------------------------------------------------------------
console.log(`\n3. Branch pairs at Lv ${LEVEL} (mids) and Lv 28 (finals)`);
const pairs = [['embercoil', 'scaldrin', LEVEL], ['boulderhide', 'mosstusk', LEVEL], ['galefang', 'duskmaw', LEVEL],
  ['salamagnus', 'thermarch', 28], ['airadon', 'zaratusk', 28], ['zenithowl', 'lunavore', 28]];
for (const [a, b, lv] of pairs) {
  let w = 0;
  const t = [];
  for (let i = 0; i < FIGHTS / 2; i += 1) { const r = duel(a, b, lv); w += r.wins; t.push(...r.turns); }
  console.log(`   ${a.padEnd(11)} vs ${b.padEnd(11)} ${pct(w / FIGHTS)}  median ${median(t)} turns`);
  if (w / FIGHTS < 0.35 || w / FIGHTS > 0.65) problems.push(`${a} vs ${b}: ${pct(w / FIGHTS)} (want 35-65%)`);
}

// --- 4. round-robin --------------------------------------------------------------------------------
console.log(`\n4. Round-robin at Lv ${LEVEL}, ${FIGHTS / 4} fights per pairing (overall win rate; median turns)`);
const pool = ids.filter((id) => id !== 'vaelgrim');
const rate = {};
const turnsOf = {};
for (const a of pool) {
  let w = 0;
  let n = 0;
  const t = [];
  for (const b of pool) {
    if (a === b) continue;
    for (let i = 0; i < FIGHTS / 8; i += 1) { const r = duel(a, b, LEVEL); w += r.wins; n += 2; t.push(...r.turns); }
  }
  rate[a] = w / n;
  turnsOf[a] = median(t);
}
for (const [name, st] of [['wild', 0], ['starter', 1], ['mid', 2], ['final', 3]]) {
  const group = pool.filter((id) => stageOf(id) === st).sort((x, y) => rate[y] - rate[x]);
  console.log(`   ${name}`);
  for (const id of group) console.log(`     ${id.padEnd(12)} ${designs[id].type.padEnd(7)} ${pct(rate[id])}  ${turnsOf[id]} turns`);
  const rs = group.map((id) => rate[id]);
  const mean = rs.reduce((s, x) => s + x, 0) / rs.length;
  for (const id of group) if (rate[id] - mean > 0.25 || mean - rate[id] > 0.25) problems.push(`${id}: ${pct(rate[id])} overall vs its stage's mean ${pct(mean)}`);
}

// --- 4b. the guardian ------------------------------------------------------------------------
// Vaelgrim is excluded from the round robin (it is a boss, not a catchable species), so it used
// to escape every balance change: the 2026-10-10 type softening made it beat the g3-slice run
// twice before the win. A lead creature at the level the slice reaches, against it, at its level.
console.log('\n4b. The guardian at the level a slice run reaches');
for (const lead of ['cinderlet', 'tuskit', 'zephling']) {
  let w = 0;
  const t = [];
  // 60 fights swung a lead's rate by 6 points run to run; 240 keeps the tuning honest.
  for (let i = 0; i < FIGHTS * 2; i += 1) {
    const r = fight(lead, 'vaelgrim', 13, guardian.level);
    if (r.won) w += 1;
    t.push(r.turns);
  }
  const rateVs = w / (FIGHTS * 2);
  console.log(`   ${lead.padEnd(11)} vs vaelgrim ${pct(rateVs)}  median ${median(t)} turns`);
  // A lead of the type the guardian is weak to should win often; the band only catches a boss
  // that is hopeless or a pushover for everyone.
  // zephling is the fast starter and the guardian is slow, so it sits high by design; 6 points
  // of boss HP swings these rates by 13, so tune in steps of 2-3.
  const shown = Math.round(rateVs * 100);   // compare what we print, or 39.96% fails as '40%'
  if (shown < 40 || shown > 88) problems.push(`${lead} vs vaelgrim: ${pct(rateVs)} (want 40-88%)`);
}

// --- 5. type chart ---------------------------------------------------------------------------------
console.log('\n5. Type chart (hits hard / resists)');
for (const t of Object.keys(types).filter((k) => !k.startsWith('_'))) {
  const strong = Object.entries(types[t]).filter(([, m]) => m > 1).map(([k]) => k);
  const resists = Object.keys(types).filter((k) => !k.startsWith('_') && types[k][t] < 1);
  const species = pool.filter((id) => designs[id].type === t).length;
  console.log(`   ${t.padEnd(8)} hits hard: ${(strong.join(', ') || '-').padEnd(22)} resists: ${(resists.join(', ') || '-').padEnd(22)} ${species} species`);
}

console.log(problems.length ? `\n${problems.length} outside the targets:\n  ${problems.join('\n  ')}` : '\nEverything inside the targets.');

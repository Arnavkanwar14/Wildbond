// Balance sim (HANDOFF G3): node scripts/sim-battles.mjs
// Runs the real battle engine in Node. Every starter meets every wild species at parity (the wild
// species' zone level, both sides the same level), 200 fights per matchup; timing and move choice
// are an average player (scripts/sim-play.mjs). Targets: median turns 3-5 per matchup (2 allowed when the starter is super
// effective), no wild species winning over 65%.
// Then the Guardian: a party of three at `GUARDIAN_PARTY_LEVEL` against Vaelgrim with its phases.
import { readFileSync } from 'node:fs';
import { Roster } from '../src/game/monster.js';
import { Battle } from '../src/battle/engine.js';
import { playOut, newTally, tallyLine } from './sim-play.mjs';

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
const rules = load('battle');
const spawns = load('spawns');
const guardian = load('guardian');
const roster = new Roster({
  designs: { ...load('creatures').species, ...load('creatures-wild').species },
  stats: load('species-stats'),
  moves: load('moves'),
  types: load('types'),
  progression: load('progression'),
  evolution: load('evolution'),
});

const FIGHTS = 200;
const STARTERS = ['cinderlet', 'tuskit', 'zephling'];
const GUARDIAN_PARTY_LEVEL = Number(process.env.GUARDIAN_PARTY_LEVEL || 13);

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** One fight to the end, counted into `tally` when given. Returns { won, turns }. */
function fight(party, foes, rng, extra = {}, tally = null) {
  const b = new Battle({ roster, rules, party, foes, rng, cards: 0, wild: true, canFlee: false, ...extra });
  return playOut(b, rng, rules.stab, tally);
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);

// --- wild matchups at parity ---------------------------------------------------------------
const wildLevels = {};
for (const zone of Object.values(spawns.zones)) {
  for (const e of zone.entries) {
    const mid = Math.round((e.levels[0] + e.levels[1]) / 2);
    wildLevels[e.species] = Math.max(wildLevels[e.species] ?? 0, mid);
  }
}
const rng = mulberry32(2026);
const problems = [];
const allWild = newTally();
console.log('wild species   level  ' + STARTERS.map((s) => s.padEnd(18)).join('') + 'wild wins  inside the fights');
for (const [wild, level] of Object.entries(wildLevels)) {
  let wildWins = 0;
  const tally = newTally();
  const cells = STARTERS.map((starter) => {
    const turns = [];
    let wins = 0;
    for (let i = 0; i < FIGHTS; i += 1) {
      const r = fight([roster.create(starter, level)], [roster.create(wild, level)], rng, {}, tally);
      if (r.won) wins += 1; else wildWins += 1;
      turns.push(r.turns);
    }
    const m = median(turns);
    // A starter with a super-effective move ending it in 2 turns is the reward for reading types, not a flaw.
    const strong = [roster.species(starter).type, ...roster.movesAt(starter, level).map((id) => roster.move(id).type)]
      .some((type) => roster.typeMultiplier(type, roster.species(wild).type) > 1);
    if (m > 5 || (m < 3 && !strong)) problems.push(`${starter} vs ${wild} (Lv ${level}): median ${m} turns`);
    return `${pct(wins / FIGHTS)} win, ${m} turns`.padEnd(18);
  });
  const share = wildWins / (FIGHTS * STARTERS.length);
  if (share > 0.65) problems.push(`${wild} wins ${pct(share)} at parity`);
  console.log(`${wild.padEnd(14)} ${String(level).padStart(5)}  ${cells.join('')}${pct(share)}       ${tallyLine(tally)}`);
  for (const k of Object.keys(allWild)) allWild[k] += tally[k];
}
console.log(`all wild fights: ${tallyLine(allWild)}`);

// --- the guardian --------------------------------------------------------------------------
// The starter plus the two species most players will have sealed on the way (one per gate zone).
console.log(`\nVaelgrim Lv ${guardian.level} vs a party of three at Lv ${GUARDIAN_PARTY_LEVEL}:`);
for (const starter of STARTERS) {
  const turns = [];
  let wins = 0;
  const tally = newTally();
  for (let i = 0; i < FIGHTS; i += 1) {
    const party = [starter, 'pebblehorn', 'rillfin'].map((s) => roster.create(s, GUARDIAN_PARTY_LEVEL));
    const r = fight(party, [roster.create(guardian.species, guardian.level)], rng, { wild: false, phases: guardian.phases }, tally);
    if (r.won) wins += 1;
    turns.push(r.turns);
  }
  console.log(`  ${starter.padEnd(10)} ${pct(wins / FIGHTS)} win, median ${median(turns)} turns   ${tallyLine(tally)}`);
}

console.log(problems.length ? `\n${problems.length} outside the targets:\n  ${problems.join('\n  ')}` : '\nAll matchups inside the targets.');

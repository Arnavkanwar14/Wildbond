// NEXT-LEVEL plan, track 2 evidence (read-only): what actually happens inside fights.
// Runs the real engine in Node (no browser) and counts events per fight under several player
// policies and skill levels, so "how it feels" claims rest on numbers:
//   node scripts/checks/nl-battle-probe.mjs
import { readFileSync } from 'node:fs';
import { Roster } from '../../src/game/monster.js';
import { Battle } from '../../src/battle/engine.js';

const load = (name) => JSON.parse(readFileSync(new URL('../../data/' + name + '.json', import.meta.url), 'utf8'));
const rules = load('battle');
const spawns = load('spawns');
const guardian = load('guardian');
const roster = new Roster({
  designs: { ...load('creatures').species, ...load('creatures-wild').species },
  stats: load('species-stats'), moves: load('moves'), types: load('types'),
  progression: load('progression'), evolution: load('evolution'),
});
function mulberry32(seed) {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
const SKILL = {
  none: { sp: 0, sr: 0, bp: 0, br: 0 },
  average: { sp: 0.2, sr: 0.4, bp: 0.15, br: 0.35 },
  expert: { sp: 0.6, sr: 0.3, bp: 0.5, br: 0.4 },
};
const score = (m) => m.power * (m.hits || 1) * m.multiplier * (m.stab ? rules.stab : 1);
const affordable = (o) => [...o.moves, o.basic].filter((m) => m.affordable);
const POLICY = {
  // sim-play.mjs's player: best affordable 80%, any affordable otherwise.
  average: (o, rng) => { const can = affordable(o); const best = [...can].sort((a, b) => score(b) - score(a))[0]; return rng() < 0.8 ? best : can[Math.floor(rng() * can.length)]; },
  best: (o) => affordable(o).sort((a, b) => score(b) - score(a))[0],
  strikeOnly: (o) => o.basic,
  // Opens with a support move when it knows one and can pay, then plays best.
  supportFirst: (o, rng, st) => { const s = o.moves.find((m) => !m.power && m.affordable); if (s && st.turn === 0) return s; return POLICY.best(o); },
  random: (o, rng) => { const can = affordable(o); return can[Math.floor(rng() * can.length)]; },
};

function fight(party, foes, rng, policy, skill, extra = {}) {
  const b = new Battle({ roster, rules, party, foes, rng, cards: 0, wild: true, canFlee: false, ...extra });
  const c = { breaks: 0, skips: 0, surges: 0, status: 0, support: 0, actions: 0, counters: 0, parries: 0, costly: 0, close: 0, starved: 0, hpLeft: 0 };
  const K = SKILL[skill];
  const run = (gen) => {
    let step = gen.next();
    while (!step.done) {
      const ev = step.value; let ans;
      if (ev.type === 'choose-replacement') ans = ev.options[0].index;
      else if (ev.type === 'timing') { const r = rng(); ans = ev.role === 'brace' ? (r < K.bp ? 'perfect' : r < K.bp + K.br ? 'resonant' : 'plain') : (r < K.sp ? 'perfect' : r < K.sp + K.sr ? 'resonant' : 'plain'); }
      else if (ev.type === 'break') c.breaks += 1;
      else if (ev.type === 'broken-skip') c.skips += 1;
      else if (ev.type === 'status') c.status += 1;
      else if (ev.type === 'counter') c.counters += 1;
      else if (ev.type === 'hit' && ev.parry) c.parries += 1;
      step = gen.next(ans);
    }
  };
  run(b.start());
  const st = { turn: 0 };
  while (!b.over && b.turns < 60) {
    const o = b.options();
    let action;
    if (o.surge?.ready) { action = { kind: 'surge' }; c.surges += 1; }
    else {
      const all = [...o.moves, o.basic];
      const can = all.filter((m) => m.affordable).sort((x, y) => score(y) - score(x));
      const top = [...all].sort((x, y) => score(y) - score(x))[0];
      if (!top.affordable) c.starved += 1; // the strongest move is out of Focus reach
      if (can.length > 1 && score(can[1]) >= score(can[0]) * 0.8) c.close += 1; // a real second option
      const m = POLICY[policy](o, rng, st);
      if (!m.power) c.support += 1;
      if (m.cost >= 2) c.costly += 1;
      action = { kind: 'move', moveId: m.id };
    }
    c.actions += 1; st.turn += 1;
    run(b.turn(action));
  }
  const lead = party[0];
  c.hpLeft = Math.max(0, lead.hp) / roster.stats(lead).hp;
  return { won: b.result === 'win', turns: b.turns, c, focusEnd: b.st(b.ally).focus };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const pc = (x) => Math.round(x * 100);

const wildLevels = {};
for (const zone of Object.values(spawns.zones)) for (const e of zone.entries) wildLevels[e.species] = Math.max(wildLevels[e.species] ?? 0, Math.round((e.levels[0] + e.levels[1]) / 2));
const STARTERS = ['cinderlet', 'tuskit', 'zephling'];
const MIDS = ['embercoil', 'scaldrin', 'boulderhide', 'mosstusk', 'galefang', 'duskmaw'];
const WILD2 = ['galeclock', 'obakandle', 'oneirmoth', 'ringelder', 'briarwarden', 'fossegrim', 'lotusage', 'monocrag', 'lindmaw'];

function suite(name, pairs, policy, skill, N, extra) {
  const rng = mulberry32(2026);
  const R = [];
  for (const [a, la, f, lf] of pairs) for (let i = 0; i < N; i += 1) R.push(fight([roster.create(a, la)], [roster.create(f, lf)], rng, policy, skill, extra));
  const sum = (k) => R.reduce((s, r) => s + r.c[k], 0);
  const acts = sum('actions');
  return {
    set: name, policy, skill, fights: R.length,
    win: pc(mean(R.map((r) => (r.won ? 1 : 0)))), turns: median(R.map((r) => r.turns)), turnsMean: +mean(R.map((r) => r.turns)).toFixed(1),
    hpLeftOnWin: pc(mean(R.filter((r) => r.won).map((r) => r.c.hpLeft))),
    breakFights: pc(mean(R.map((r) => (r.c.breaks ? 1 : 0)))), breakPaidOff: pc(sum('skips') / Math.max(1, sum('breaks'))),
    surgeFights: pc(mean(R.map((r) => (r.c.surges ? 1 : 0)))), statusFights: pc(mean(R.map((r) => (r.c.status ? 1 : 0)))),
    supportShare: pc(sum('support') / acts), costlyShare: pc(sum('costly') / acts), starvedShare: pc(sum('starved') / acts), closeChoice: pc(sum('close') / acts),
    parriesPerFight: +(sum('parries') / R.length).toFixed(2), countersPerFight: +(sum('counters') / R.length).toFixed(2), focusEnd: +mean(R.map((r) => r.focusEnd)).toFixed(1),
  };
}

const early = []; for (const s of STARTERS) for (const [w, l] of Object.entries(wildLevels)) early.push([s, l, w, l]);
const mid = []; for (const m of MIDS) for (const w of WILD2) mid.push([m, 20, w, 20]);
const boss = STARTERS.map((s) => [s, 13, guardian.species, guardian.level]);
const out = { rows: [] };
for (const [name, pairs, N, extra] of [['early', early, 60, {}], ['mid20', mid, 30, {}], ['guardian', boss, 300, { wild: false, phases: guardian.phases }]]) {
  for (const policy of ['average', 'best', 'strikeOnly', 'supportFirst', 'random']) out.rows.push(suite(name, pairs, policy, 'average', N, extra));
  for (const skill of ['none', 'expert']) out.rows.push(suite(name, pairs, 'best', skill, N, extra));
}
// What a player can even choose from at the levels the first hour covers.
out.kits = {};
for (const s of STARTERS) for (const lv of [5, 8, 11, 14]) {
  out.kits[s + '@' + lv] = roster.movesAt(s, lv).map((id) => { const m = roster.move(id); return id + '(' + (m.power || 'sup') + (m.hits > 1 ? 'x' + m.hits : '') + ',c' + (m.cost || 0) + ')'; }).join(' ');
}
const cols = ['set', 'policy', 'skill', 'win', 'turns', 'turnsMean', 'hpLeftOnWin', 'breakFights', 'breakPaidOff', 'surgeFights', 'statusFights', 'supportShare', 'costlyShare', 'starvedShare', 'closeChoice', 'parriesPerFight', 'countersPerFight', 'focusEnd'];
console.log(cols.join(' | '));
for (const r of out.rows) console.log(cols.map((k) => r[k]).join(' | '));
console.log(JSON.stringify(out.kits, null, 1));

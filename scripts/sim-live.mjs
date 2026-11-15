// Plays the real-time fight TRIAL (src/battle/live.js) in Node with scripted players, so the
// design can be judged before anyone stages it: does skill matter, and is there a decision every
// few seconds? Two degenerate bots must do clearly worse than the average one, or the fight has
// no decision in it: 'mash' fires every move off cooldown and never defends, 'walkaway' only walks.
//   node scripts/sim-live.mjs            (FIGHTS=400 by default, SEED=7)
import fs from 'fs';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const live = J('live.json');
const FIGHTS = +(process.env.FIGHTS ?? 400);
const DT = 1 / 60;
const MAX_T = 240;

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/**
 * A bot: each step it may command a slot, press Space at a time, and move the apprentice.
 * skill: { parry: share of rings it parries, err: press error sd in s, dodge: share it walks out of, react: s before it reacts, attack: true }
 */
function makeBot(kind, rng) {
  const P = {
    none: { attack: false },
    mash: { attack: true, mash: true },
    walkaway: { attack: false, walkaway: true },
    average: { attack: true, parry: 0.35, err: 0.09, dodge: 0.45, react: 0.35, think: 0.6, support: 0.5 },
    expert: { attack: true, parry: 0.6, err: 0.045, dodge: 0.38, react: 0.22, think: 0.3, support: 1 },
  }[kind];
  const me = { x: 0, z: 0 };
  let plan = null; // the current ring's answer: { kind: 'parry'|'dodge'|'take', pressAt, to }
  let lastRingStart = -1;
  let nextThink = 0;
  return {
    me,
    decide(fight) {
      const out = { command: null, parryAt: null, apprentice: me, decision: false };
      const v = fight.view();
      const ai = fight.foe.ai;
      const t = fight.time;
      if (P.walkaway) { const away = { x: me.x - fight.foe.at.x, z: me.z - fight.foe.at.z }; const l = Math.hypot(away.x, away.z) || 1; me.x += (away.x / l) * 3.6 * DT; me.z += (away.z / l) * 3.6 * DT; if (t < DT * 1.5) out.decision = true; return out; }
      // A new ring: choose an answer once, after a reaction delay.
      if (ai.state === 'windup' && ai.start !== lastRingStart && t >= ai.start + (P.react ?? 0)) {
        lastRingStart = ai.start;
        const r = rng();
        if (P.parry && r < P.parry) plan = { kind: 'parry', pressAt: ai.impact - 0.05 + gauss(rng) * P.err };
        else if (P.dodge && r < P.parry + P.dodge) {
          // Step sideways out of the ring: the creature heels after you.
          const ring = ai.ring; const dx = me.x - ring.x, dz = me.z - ring.z; const l = Math.hypot(dx, dz) || 1;
          plan = { kind: 'dodge', to: { x: ring.x + (dx / l) * (ring.r + 2.2) - (dz / l) * 1.5, z: ring.z + (dz / l) * (ring.r + 2.2) + (dx / l) * 1.5 } };
        } else plan = { kind: 'take' };
        if (plan.kind !== 'take') out.decision = true;
      }
      if (ai.state !== 'windup') plan = plan?.kind === 'dodge' ? plan : null;
      if (plan?.kind === 'parry' && t >= plan.pressAt) { out.parryAt = t; plan = { kind: 'done' }; }
      if (plan?.kind === 'dodge') {
        const dx = plan.to.x - me.x, dz = plan.to.z - me.z; const l = Math.hypot(dx, dz);
        if (l < 0.2 || (ai.state !== 'windup' && rng() < 0.02)) plan = null;
        else { me.x += (dx / l) * Math.min(l, 3.6 * DT); me.z += (dz / l) * Math.min(l, 3.6 * DT); }
      }
      // Attacks: mash fires anything ready; the others think every so often and do not send the
      // creature in while a ring is about to close on it.
      if (P.attack && !fight.ally.act && t >= nextThink) {
        const ready = v.moves.map((m, i) => ({ ...m, i })).filter((m) => m.cool <= 0);
        if (P.mash) { if (ready.length) { out.command = ready[0].i; out.decision = true; } }
        else {
          nextThink = t + P.think;
          const busy = ai.state === 'windup' && ai.impact - t < 0.9 && plan?.kind !== 'parry';
          if (!busy && ready.length) {
            const sup = ready.find((m) => !fight.move(m.id).power);
            const pick = sup && rng() < P.support && !fight.ally.buffs.some((b) => b.until > t) ? sup : ready.filter((m) => fight.move(m.id).power).sort((p, q) => fight.move(q.id).power * (fight.move(q.id).hits || 1) - fight.move(p.id).power * (fight.move(p.id).hits || 1))[0];
            if (pick) { out.command = pick.i; out.decision = true; }
          }
        }
      }
      return out;
    },
  };
}

function fight(starter, kind, seed) {
  const rng = mulberry(seed);
  const ally = roster.create(starter, live.allyLevel);
  const foe = roster.create(live.foe, live.foeLevel);
  const F = new LiveFight({ roster, rules, live, ally, foe, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, rng });
  const bot = makeBot(kind, mulberry(seed * 31 + 1));
  const decisions = [];
  let parries = 0, perfect = 0, dodged = 0, rings = 0, hitsTaken = 0;
  while (!F.over && F.time < MAX_T) {
    const inp = bot.decide(F);
    if (inp.decision) decisions.push(F.time);
    for (const e of F.step(DT, inp)) {
      if (e.type === 'windup' && e.side === 'foe') rings += 1;
      if (e.type === 'dodged') dodged += 1;
      if (e.type === 'hit' && e.side === 'foe') { hitsTaken += 1; if (e.grade === 'perfect' || e.grade === 'resonant') parries += 1; if (e.grade === 'perfect') perfect += 1; }
    }
  }
  const gaps = decisions.slice(1).map((t, i) => t - decisions[i]);
  return { result: F.over ?? 'timeout', time: F.time, gaps, rings, dodged, parries, perfect, hitsTaken };
}

const med = (a) => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
const pct = (n, d) => `${Math.round((100 * n) / Math.max(1, d))}%`;
const seed0 = +(process.env.SEED ?? 7);
console.log(`Live trial: Lv ${live.allyLevel} starter vs Lv ${live.foeLevel} ${live.foe}, ${FIGHTS} fights per row, hpScale ${JSON.stringify(live.hpScale)}`);
console.log('starter    bot       win   lose  fled  timeout  median s  gap s  rings  dodged  parried(perfect)');
const table = {};
for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
  for (const kind of ['none', 'walkaway', 'mash', 'average', 'expert']) {
    const R = Array.from({ length: FIGHTS }, (_, i) => fight(starter, kind, seed0 * 1000 + i));
    const n = (r) => R.filter((x) => x.result === r).length;
    const rings = R.reduce((s, x) => s + x.rings, 0);
    const row = { win: n('win') / FIGHTS, time: med(R.map((x) => x.time)), gap: med(R.flatMap((x) => x.gaps)) };
    table[`${starter}/${kind}`] = row;
    console.log(`${starter.padEnd(10)} ${kind.padEnd(9)} ${pct(n('win'), FIGHTS).padStart(4)} ${pct(n('lose'), FIGHTS).padStart(5)} ${pct(n('fled'), FIGHTS).padStart(5)} ${pct(n('timeout'), FIGHTS).padStart(7)}  ${row.time.toFixed(1).padStart(8)}  ${(row.gap ?? 0).toFixed(2).padStart(5)}  ${String(rings).padStart(5)}  ${pct(R.reduce((s, x) => s + x.dodged, 0), rings).padStart(6)}  ${pct(R.reduce((s, x) => s + x.parries, 0), rings)}(${pct(R.reduce((s, x) => s + x.perfect, 0), rings)})`);
  }
}
// Targets for a fight worth judging: average 60-90% win in 20-60 s with a decision gap <= 4 s;
// expert beats average; mash and walkaway each at least 15 points below average.
const problems = [];
for (const s of ['cinderlet', 'tuskit', 'zephling']) {
  const a = table[`${s}/average`], e = table[`${s}/expert`], m = table[`${s}/mash`], w = table[`${s}/walkaway`];
  if (a.win < 0.6 || a.win > 0.9) problems.push(`${s}: average wins ${pct(a.win, 1)} (target 60-90%)`);
  if (a.time < 20 || a.time > 60) problems.push(`${s}: average fight ${a.time.toFixed(0)} s (target 20-60)`);
  if (a.gap > 4) problems.push(`${s}: average decision gap ${a.gap.toFixed(1)} s (target <= 4)`);
  if (e.win <= a.win) problems.push(`${s}: expert ${pct(e.win, 1)} does not beat average ${pct(a.win, 1)}`);
  if (m.win > a.win - 0.15) problems.push(`${s}: mash ${pct(m.win, 1)} is within 15 points of average ${pct(a.win, 1)}`);
  if (w.win > a.win - 0.15) problems.push(`${s}: walkaway ${pct(w.win, 1)} is within 15 points of average`);
}
console.log(problems.length ? `\nProblems:\n- ${problems.join('\n- ')}` : '\nEverything inside the targets.');

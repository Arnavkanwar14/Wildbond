// The PRE-2026-11-23 sim, kept byte-for-byte in behaviour for the byte-identity checks in
// scripts/test-live-controls.mjs and test-live-moves.mjs (its bots never roll, seal, recall, surge or
// press for Resonance, and it steps at a fixed 60 fps). Balance with scripts/sim-live.mjs instead.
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
// The module data (src/battle/live/*.js); TEMPERAMENT picks the foe's brain (live-foes.json archetypes), FOE its species.
const mods = { foes: J('live-foes.json'), moves: J('live-moves.json'), controls: J('live-controls.json') };
const TEMPERAMENT = process.env.TEMPERAMENT ?? null;
const FOE = process.env.FOE ?? live.foe;
const FIGHTS = +(process.env.FIGHTS ?? 400);
const DT = 1 / 60;
const MAX_T = 240;

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// What a player sees of the foe: its most urgent zone on your creature (any brain, any shape).
const threatView = (F) => { const z = F.threat(); return z ? { state: 'windup', start: z.start, impact: z.impact, locked: z.locked, ring: { x: z.x, z: z.z, r: z.r }, shape: z.shape, dir: z.dir, width: z.width, parryable: !!z.parryable } : { state: 'none' }; };
// Out of a lane or a bolt's line: step across it (perpendicular to its aim), not away from its anchor (the foe).
const acrossLane = (ai) => ai.shape === 'strip' || ai.shape === 'bolt';
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/**
 * A bot: each step it may command a slot, press Space at a time, and move the apprentice.
 * skill: { parry: share of rings it parries, err: press error sd in s, dodge: share it walks out of, react: s before it reacts, attack: true }
 */
// 'human' plays like scripts/checks/live-playtest.mjs: reacts 0.35 s after a ring appears, then
// 45% walks sideways (A/D) until 0.2 s after the impact, 40% presses Space with +-0.09 s error, 15%
// ignores it; commands a RANDOM ready move every 0.6 s unless a ring closes within 0.9 s.
// 'strafe' never stops walking in a circle round the foe, fires moves off cooldown, never parries.
// Seconds from the ring locking (bright, with a tick) to the first step: walking before the lock
// does nothing, the ring follows the creature.
const LOCK_REACT = { human: 0.33, spread: 0.26, average: 0.3, expert: 0.2 };
// A real key reaches the fight late: a frame, then the apprentice accelerating past walkFrom.
// Measured with scripts/checks/live-step-probe.mjs at ~0.1 s; 0.08 assumes a 60 fps screen.
const INPUT_LAG = 0.08;
function makeHuman(rng, strafe = false) {
  const me = { x: 0, z: 0 };
  let seen = -1, plan = null, nextCmd = 0, ang = 0;
  const step = (dir, F) => { const dx = F.foe.at.x - me.x, dz = F.foe.at.z - me.z, l = Math.hypot(dx, dz) || 1; me.x += (-dz / l) * dir * 3.6 * DT; me.z += (dx / l) * dir * 3.6 * DT; };
  return {
    me, rings: [],
    decide(F) {
      const out = { command: null, parryAt: null, apprentice: me, decision: false };
      const ai = threatView(F), t = F.time;
      if (strafe) { step(1, F); }
      else {
        if (ai.state === 'windup' && ai.start !== seen && t > ai.start + 0.35) {
          seen = ai.start; const r = rng(); let r_walk = false;
          if (r >= 0.45 && r < 0.85 && !ai.parryable) r_walk = true;
          plan = r < 0.45 || r_walk ? { k: 'walk', until: ai.impact + 0.2, dir: rng() < 0.5 ? 1 : -1, react: LOCK_REACT.human + (rng() - 0.5) * LOCK_REACT.spread } : r < 0.85 ? { k: 'parry', at: ai.impact - 0.05 + (rng() - 0.5) * 0.18 } : { k: 'ignore' };
          this.rings.push({ answer: plan.k, phase: F.ally.act?.phase ?? 'heel', telegraph: +(ai.impact - ai.start).toFixed(2), r: ai.ring.r, ring: { ...ai.ring } });
          out.decision = plan.k !== 'ignore';
        }
        if (plan?.k === 'walk') { if (ai.locked && plan.lockAt === undefined) plan.lockAt = t; if (t >= plan.until) plan = null; else if (plan.lockAt !== undefined && t >= plan.lockAt + plan.react + INPUT_LAG) step(plan.dir, F); }
        if (plan?.k === 'parry' && t >= plan.at) { out.parryAt = t; plan = null; }
      }
      if (t >= nextCmd && !F.ally.act) {
        nextCmd = t + (strafe ? 0 : 0.6);
        const v = F.view(); const busy = !strafe && ai.state === 'windup' && ai.impact - t < 0.9;
        const ready = v.moves.map((m, i) => i).filter((i) => v.moves[i].cool <= 0);
        if (!busy && ready.length) { out.command = strafe ? ready[0] : ready[Math.floor(rng() * ready.length)]; out.decision = true; }
      }
      return out;
    },
  };
}

function makeBot(kind, rng) {
  if (kind === 'human' || kind === 'strafe') return makeHuman(rng, kind === 'strafe');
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
      const ai = threatView(fight);
      const t = fight.time;
      if (P.walkaway) { const away = { x: me.x - fight.foe.at.x, z: me.z - fight.foe.at.z }; const l = Math.hypot(away.x, away.z) || 1; me.x += (away.x / l) * 3.6 * DT; me.z += (away.z / l) * 3.6 * DT; if (t < DT * 1.5) out.decision = true; return out; }
      // A new ring: choose an answer once, after a reaction delay.
      if (ai.state === 'windup' && ai.start !== lastRingStart && t >= ai.start + (P.react ?? 0)) {
        lastRingStart = ai.start;
        const r = rng();
        if (P.parry && r < P.parry && ai.parryable) plan = { kind: 'parry', pressAt: ai.impact - 0.05 + gauss(rng) * P.err };
        else if (P.dodge && (r < P.parry + P.dodge || (r < P.parry && !ai.parryable))) {
          if (acrossLane(ai)) { const ux = Math.cos(ai.dir), uz = -Math.sin(ai.dir), side = (me.x - ai.ring.x) * ux + (me.z - ai.ring.z) * uz >= 0 ? 1 : -1, d = (ai.width ?? 2 * ai.ring.r) / 2 + 2.2; plan = { kind: 'dodge', to: { x: me.x + ux * side * d, z: me.z + uz * side * d } }; } else {
          // Step sideways out of the ring: the creature heels after you.
          const ring = ai.ring; const dx = me.x - ring.x, dz = me.z - ring.z; const l = Math.hypot(dx, dz) || 1;
          plan = { kind: 'dodge', to: { x: ring.x + (dx / l) * (ring.r + 2.2) - (dz / l) * 1.5, z: ring.z + (dz / l) * (ring.r + 2.2) + (dx / l) * 1.5 } };
          }
        } else plan = { kind: 'take' };
        if (plan.kind !== 'take') out.decision = true;
      }
      if (ai.state !== 'windup') plan = plan?.kind === 'dodge' ? plan : null;
      if (plan?.kind === 'parry' && t >= plan.pressAt) { out.parryAt = t; plan = { kind: 'done' }; }
      if (plan?.kind === 'dodge' && ai.locked && plan.lockAt === undefined) plan.lockAt = t;
      if (plan?.kind === 'dodge' && (ai.state !== 'windup' || (plan.lockAt !== undefined && t >= plan.lockAt + LOCK_REACT[kind] + INPUT_LAG))) {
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
  const foe = roster.create(FOE, live.foeLevel);
  const F = new LiveFight({ roster, rules, live, ...mods, ally, foe, temperament: TEMPERAMENT, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng });
  const bot = makeBot(kind, mulberry(seed * 31 + 1));
  const decisions = [];
  let parries = 0, perfect = 0, dodged = 0, rings = 0, hitsTaken = 0; const hitAmounts = [];
  while (!F.over && F.time < MAX_T) {
    const inp = bot.decide(F);
    if (inp.decision) decisions.push(F.time);
    for (const e of F.step(DT, inp)) {
      if (e.type === 'windup' && e.side === 'foe') rings += 1;
      if (e.type === 'dodged' && e.side === 'foe') dodged += 1;
      if (bot.rings && e.side === 'foe' && (e.type === 'hit' || e.type === 'dodged')) { const last = bot.rings[bot.rings.length - 1]; if (last && last.out === undefined) { last.out = e.type === 'dodged' ? 'dodged' : e.grade ?? 'hit'; last.dist = +Math.hypot(F.ally.at.x - last.ring.x, F.ally.at.z - last.ring.z).toFixed(2); } }
      if (e.type === 'hit' && e.side === 'foe') { hitsTaken += 1; if (!e.grade) hitAmounts.push(e.amount / e.maxHp); if (e.grade === 'perfect' || e.grade === 'resonant') parries += 1; if (e.grade === 'perfect') perfect += 1; }
    }
  }
  const gaps = decisions.slice(1).map((t, i) => t - decisions[i]);
  return { result: F.over ?? 'timeout', time: F.time, gaps, rings, dodged, parries, perfect, hitsTaken, ringLog: bot.rings ?? [], hitAmounts };
}

const med = (a) => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
const pct = (n, d) => `${Math.round((100 * n) / Math.max(1, d))}%`;
const seed0 = +(process.env.SEED ?? 7);
console.log(`Live trial: Lv ${live.allyLevel} starter vs Lv ${live.foeLevel} ${FOE} (temperament ${TEMPERAMENT ?? "none: basic brain"}), ${FIGHTS} fights per row, hpScale ${JSON.stringify(live.hpScale)}`);
console.log('starter    bot       win   lose  fled  escaped  timeout  median s  gap s  rings  dodged  parried(perfect)');
const table = {};
const ringTables = {};
const hitShare = {};
for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
  for (const kind of ['none', 'walkaway', 'mash', 'strafe', 'human', 'average', 'expert']) {
    const R = Array.from({ length: FIGHTS }, (_, i) => fight(starter, kind, seed0 * 1000 + i));
    const n = (r) => R.filter((x) => x.result === r).length;
    const rings = R.reduce((s, x) => s + x.rings, 0);
    const row = { win: n('win') / FIGHTS, time: med(R.map((x) => x.time)), gap: med(R.flatMap((x) => x.gaps)) };
    table[`${starter}/${kind}`] = row;
    if (kind === 'none') { const a = R.flatMap((x) => x.hitAmounts); hitShare[starter] = a.reduce((p, q) => p + q, 0) / Math.max(1, a.length); }
    if (kind === 'human') { const L = R.flatMap((x) => x.ringLog).filter((x) => x.out); const by = {}; for (const x of L) { const k = `${x.answer}/${x.phase}`; by[k] ??= { n: 0, out: {} }; by[k].n += 1; by[k].out[x.out] = (by[k].out[x.out] ?? 0) + 1; } ringTables[starter] = by; }
    console.log(`${starter.padEnd(10)} ${kind.padEnd(9)} ${pct(n('win'), FIGHTS).padStart(4)} ${pct(n('lose'), FIGHTS).padStart(5)} ${pct(n('fled'), FIGHTS).padStart(5)} ${pct(n('escaped'), FIGHTS).padStart(8)} ${pct(n('timeout'), FIGHTS).padStart(7)}  ${row.time.toFixed(1).padStart(8)}  ${(row.gap ?? 0).toFixed(2).padStart(5)}  ${String(rings).padStart(5)}  ${pct(R.reduce((s, x) => s + x.dodged, 0), rings).padStart(6)}  ${pct(R.reduce((s, x) => s + x.parries, 0), rings)}(${pct(R.reduce((s, x) => s + x.perfect, 0), rings)})`);
  }
}
console.log("\nHuman bot, each foe ring by answer / the creature's phase when the ring appeared -> outcome:");
for (const [s, by] of Object.entries(ringTables)) console.log(s.padEnd(10), Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `${k} ${v.n}: ${Object.entries(v.out).map(([o, n]) => `${o} ${Math.round((100 * n) / v.n)}%`).join(' ')}`).join(' | '));
// Targets for a fight worth judging: average 60-90% win in 20-60 s with a decision gap <= 4 s;
// expert beats average; mash and walkaway each at least 15 points below average.
const problems = [];
console.log("\nUnanswered foe hit, share of the creature HP:", Object.entries(hitShare).map(([k, v]) => `${k} ${Math.round(100 * v)}%`).join("  "));
// Targets: the human row (play-test pace) wins 55-85% in 20-60 s; expert beats it; mash, strafe and
// walkaway each sit 15+ points under it; an unanswered foe hit takes 18-30% of the creature's HP.
for (const s of ['cinderlet', 'tuskit', 'zephling']) {
  const h = table[`${s}/human`], e = table[`${s}/expert`];
  if (h.win < 0.55 || h.win > 0.85) problems.push(`${s}: human wins ${pct(h.win, 1)} (target 55-85%)`);
  if (h.time < 20 || h.time > 60) problems.push(`${s}: human fight ${h.time.toFixed(0)} s (target 20-60)`);
  if (h.gap > 4) problems.push(`${s}: human decision gap ${h.gap.toFixed(1)} s (target <= 4)`);
  if (e.win <= h.win) problems.push(`${s}: expert ${pct(e.win, 1)} does not beat human ${pct(h.win, 1)}`);
  for (const k of ['mash', 'strafe', 'walkaway']) { const r = table[`${s}/${k}`]; if (r.win > h.win - 0.15) problems.push(`${s}: ${k} ${pct(r.win, 1)} is within 15 points of human ${pct(h.win, 1)}`); }
  const share = hitShare[s]; if (share < 0.18 || share > 0.3) problems.push(`${s}: an unanswered hit takes ${pct(share, 1)} of HP (target 18-30%)`);
}
console.log(problems.length ? `\nProblems:\n- ${problems.join('\n- ')}` : '\nEverything inside the targets.');

// Checks src/battle/live/poses.js (the live fight's procedural whole-body poses) in Node:
// every foe tell, ally style, reaction and state tell, at small and big body sizes and several
// windup lengths, sampled at 60 fps: no NaN, no frame-to-frame jump above data/live-poses.json
// limits.step (limits.snapStep inside a pose's deliberate release window), amplitudes inside
// limits.max and test.maxPerSize, exactly back at rest afterwards; hits blending over windups,
// break-offs, the fight's end, repeated triggers, 10000 samples without allocation; then seeded
// fights from the real core (src/battle/live.js) with every event fed in.
//   node scripts/test-live-poses.mjs
import fs from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

// The allocation check needs global.gc: re-run under --expose-gc.
if (!globalThis.gc) {
  const r = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url)], { stdio: 'inherit', env: process.env });
  process.exit(r.status ?? 1);
}

const { makePoses, makeOut } = await import('../src/battle/live/poses.js');
const { LiveFight } = await import('../src/battle/live.js');
const { Roster } = await import('../src/game/monster.js');

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const C = J('live-poses.json');
const DT = 1 / 60;
const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);
const CH = ['lift', 'pitch', 'roll', 'yaw', 'squash', 'stretch', 'fwd', 'side'];
const KIND = { lift: 'metres', fwd: 'metres', side: 'metres', pitch: 'angle', roll: 'angle', yaw: 'yaw', squash: 'scale', stretch: 'scale' };
const names = (o) => Object.keys(o).filter((k) => !k.startsWith('_'));
const LIM = C.limits;
const failures = [];
let checks = 0;
const failKinds = {};
const fail = (msg) => { const k = msg.replace(/[-\d.]+/g, '#'); failKinds[k] = (failKinds[k] ?? 0) + 1; if (failKinds[k] > 3) return; if (failures.length < 40) failures.push(msg); else if (failures.length === 40) failures.push('...more'); };
const ok = (cond, msg) => { checks += 1; if (!cond) fail(msg); };

const atRest = (o) => o.lift === 0 && o.pitch === 0 && o.roll === 0 && o.yaw === 0 && o.squash === 1 && o.stretch === 1 && o.fwd === 0 && o.side === 0;
const hasNaN = (o) => CH.some((c) => !Number.isFinite(o[c]));
const longest = Math.max(...[C.foe.windups, C.ally.windups, C.reactions, C.tells].flatMap((t) => names(t).map((n) => Math.max(...CH.filter((c) => t[n][c]).map((c) => { const k = Array.isArray(t[n][c]) ? t[n][c] : t[n][c].keys; return k[k.length - 1][0]; })))));

/** Checks one frame against the limits; returns the worst step ratio (step / allowed). */
function frame(P, side, t, o, prev, tag, stats, height) {
  ok(!hasNaN(o), `${tag}: NaN at t=${t.toFixed(3)}`);
  const u = P.unit(side);
  for (const c of CH) {
    const v = o[c];
    const m = LIM.max[c];
    if (m) {
      const k = KIND[c] === 'metres' ? u : 1;
      ok(v >= m[0] * k - 1e-9 && v <= m[1] * k + 1e-9, `${tag}: ${c} ${v.toFixed(3)} outside limits at t=${t.toFixed(3)}`);
    }
    if (KIND[c] === 'metres') ok(Math.abs(v) / height <= C.test.maxPerSize + 1e-9, `${tag}: ${c} ${v.toFixed(3)} m is over ${C.test.maxPerSize} x height ${height}`);
    if (stats) { stats.min[c] = Math.min(stats.min[c], v); stats.max[c] = Math.max(stats.max[c], v); }
  }
  let worst = 0;
  if (prev) {
    const snap = P.snapping(side, t) || P.snapping(side, t - DT);
    const allow = snap ? LIM.snapStep : LIM.step;
    for (const c of CH) {
      const d = c === 'yaw' ? Math.abs(wrap(o[c] - prev[c])) : Math.abs(o[c] - prev[c]);
      const step = KIND[c] === 'metres' ? d / u : d;
      const r = step / allow[KIND[c]];
      worst = Math.max(worst, r);
      ok(r <= 1 + 1e-9, `${tag}: ${c} jumped ${step.toFixed(3)}${KIND[c] === 'metres' ? ' units' : ''} in one frame at t=${t.toFixed(3)} (limit ${allow[KIND[c]]}${snap ? ', release' : ''})`);
    }
  }
  return worst;
}

const blank = () => ({ min: Object.fromEntries(CH.map((c) => [c, Infinity])), max: Object.fromEntries(CH.map((c) => [c, -Infinity])) });

/**
 * Runs a scripted case on one side: events = [[t, side, e], ...], sampled at 60 fps until `until`,
 * then checks it is at rest with nothing playing. Returns peaks and the worst step ratio.
 */
function run(tag, side, height, events, until, { other = null } = {}) {
  const P = makePoses(C);
  P.size('ally', height); P.size('foe', height);
  const o = makeOut(), prev = {};
  const stats = blank();
  let worst = 0, first = true, ei = 0;
  const evs = [...events].sort((a, b) => a[0] - b[0]);
  const steps = Math.ceil(until / DT);
  for (let i = 0; i <= steps; i += 1) {
    const t = i * DT;
    while (ei < evs.length && evs[ei][0] <= t + 1e-9) { const [et, , e] = evs[ei]; P.event('ally', e, et); P.event('foe', e, et); ei += 1; }
    P.sample(side, t, o);
    worst = Math.max(worst, frame(P, side, t, o, first ? null : prev, tag, stats, height));
    Object.assign(prev, o);
    first = false;
    if (other) { const q = P.sample(other, t, makeOut()); ok(atRest(q), `${tag}: the ${other} side moved (${JSON.stringify(q)})`); }
  }
  ok(atRest(o), `${tag}: not at rest after ${until.toFixed(2)} s: ${JSON.stringify(o)}`);
  ok(P.count(side) === 0, `${tag}: ${P.count(side)} poses still playing at the end`);
  return { stats, worst, P };
}

const W_END = (W) => W + longest + 0.2;
const END_FADE = Math.max(C.endFade, C.yawFade);
const peaks = [];

// ---- 1. foe windup tells ----
for (const tell of names(C.foe.windups)) {
  for (const h of C.test.sizes) for (const W of C.test.windups) {
    const evs = [[0, 'foe', { type: 'windup', side: 'foe', tell, impactIn: W }]];
    if (C.foe.windups[tell].releaseOn === 'launch') evs.push([W * 0.7, 'foe', { type: 'launch', side: 'foe' }]);
    const r = run(`foe ${tell} h${h} W${W}`, 'foe', h, evs, W_END(W), { other: 'ally' });
    if (h === C.test.sizes[1] && W === 1) peaks.push(['foe ' + tell, r]);
  }
}
// The fallback chain when the windup carries no tell.
{
  const pick = (e) => { const P = makePoses(C); P.size('foe', 1); P.event('foe', { type: 'windup', side: 'foe', impactIn: 1, ...e }, 0); return JSON.stringify(P.sample('foe', 0.7, makeOut())); };
  ok(pick({ shape: 'bolt' }) === pick({ tell: 'aim' }), 'fallback: a bolt with no tell should aim');
  ok(pick({ anim: 'slam' }) === pick({ tell: 'stomp' }), 'fallback: a slam anim with no tell should stomp');
  ok(pick({}) === pick({ tell: C.foe.defaultTell }), 'fallback: nothing at all should play defaultTell');
  ok(pick({ tell: 'no-such-tell' }) === pick({ tell: C.foe.defaultTell }), 'fallback: an unknown tell should play defaultTell');
}

// ---- 2. ally windup styles (and Surge) ----
for (const style of names(C.ally.windups)) {
  for (const h of C.test.sizes) for (const W of C.test.windups) for (const surge of [false, true]) {
    const r = run(`ally ${style}${surge ? ' surge' : ''} h${h} W${W}`, 'ally', h, [[0, 'ally', { type: 'windup', side: 'ally', style, impactIn: W, surge }]], W_END(W), { other: 'foe' });
    if (h === C.test.sizes[1] && W === 1) peaks.push([`ally ${style}${surge ? ' surge' : ''}`, r]);
  }
}
// Degenerate windups: no time left, negative, missing.
for (const impactIn of [0, -0.3, undefined, NaN]) {
  run(`foe crouch impactIn ${impactIn}`, 'foe', 1, [[0.1, 'foe', { type: 'windup', side: 'foe', tell: 'crouch', impactIn }]], W_END(0.1));
}

// ---- 3. reactions and tells ----
const hitOn = (side, extra = {}) => ({ type: 'hit', side: side === 'ally' ? 'foe' : 'ally', amount: 5, multiplier: 1, crit: false, ...extra });
const REACT = [
  ['hit', 'ally', [hitOn('ally')]],
  ['hit crit super', 'ally', [hitOn('ally', { crit: true, multiplier: 1.7 })]],
  ['hit parried', 'ally', [hitOn('ally', { grade: 'perfect' })]],
  ['hit', 'foe', [hitOn('foe')]],
  ['hit crit super', 'foe', [hitOn('foe', { crit: true, multiplier: 1.7 })]],
  ['hit resonance bonus', 'foe', [hitOn('foe', { bonus: true })]],
  ['counter (reel)', 'foe', [{ type: 'counter', side: 'ally', amount: 9 }]],
  ['counter (riposte)', 'ally', [{ type: 'counter', side: 'ally', amount: 9 }]],
  ['stagger', 'foe', [{ type: 'stagger', side: 'foe', seconds: 1.6 }]],
  ['leap', 'ally', [{ type: 'leap', side: 'ally' }]],
  ['bark', 'ally', [{ type: 'bark', zone: 3 }]],
  ['surge', 'ally', [{ type: 'surge', side: 'ally', id: 'x' }]],
  ['tell guard', 'foe', [{ type: 'tell', tell: 'guard', seconds: 1.5 }]],
  ['guard event (5 s)', 'foe', [{ type: 'guard', side: 'foe', seconds: 5, reason: 'parry' }]],
  ['tell flee', 'foe', [{ type: 'tell', tell: 'flee' }]],
  ['flee event', 'foe', [{ type: 'flee', side: 'foe' }]],
  ['tell enrage', 'foe', [{ type: 'tell', tell: 'enrage' }]],
  ['enrage event', 'foe', [{ type: 'enrage', side: 'foe' }]],
  ['tell stagger', 'foe', [{ type: 'tell', tell: 'stagger' }]],
];
const holdLongest = Math.max(...names(C.tells).map((n) => (C.tells[n].hold ? C.tells[n].hold.max + C.tells[n].hold.out : 0)));
for (const [name, side, es] of REACT) {
  for (const h of C.test.sizes) {
    // A counter moves both sides (the foe reels, your creature ripostes); everything else only one.
    const other = es[0].type === 'counter' ? null : side === 'ally' ? 'foe' : 'ally';
    const r = run(`${side} ${name} h${h}`, side, h, es.map((e) => [0.05, side, e]), longest + holdLongest + 0.3, { other });
    if (h === C.test.sizes[1]) peaks.push([`${side} ${name}`, r]);
  }
}
// The same stagger twice in one step (event + tell) plays once.
{
  const P = makePoses(C);
  for (const e of [{ type: 'stagger', side: 'foe', seconds: 1.6 }, { type: 'tell', tell: 'stagger' }]) P.event('foe', e, 1);
  ok(P.count('foe') === 1, `dedupe: stagger + tell stagger in one step played ${P.count('foe')} poses`);
  // A held guard fired again extends its hold instead of restarting.
  P.event('foe', { type: 'tell', tell: 'guard', seconds: 1 }, 2);
  P.event('foe', { type: 'tell', tell: 'guard', seconds: 1 }, 2.5);
  ok(P.count('foe') === 2, `hold: guard fired twice should be one held pose (count ${P.count('foe')})`);
}

// ---- 4. a hit during a windup, a break-off, the end, repeated hits ----
for (const [who, table, key] of [['foe', C.foe.windups, 'tell'], ['ally', C.ally.windups, 'style']]) {
  for (const name of names(table)) for (const h of C.test.sizes) {
    const W = 1;
    const wind = { type: 'windup', side: who, [key]: name, impactIn: W };
    for (const at of [0.2, 0.5, 0.9, 1.05, 1.3]) {
      run(`${who} ${name} + hit at ${at} h${h}`, who, h, [[0, who, wind], [at, who, hitOn(who, { crit: true })]], W_END(W));
    }
    if (who === 'ally') for (const at of [0.5, 1.03]) for (const type of ['fizzle', 'break-off']) {
      // A break-off is followed by the leap in the same step.
      run(`ally ${name} ${type} at ${at} h${h}`, who, h, [[0, who, wind], [at, who, { type, side: 'ally' }], [at, who, { type: 'leap', side: 'ally' }]], W_END(W));
    }
    for (const at of [0.5, 1.05]) {
      const r = run(`${who} ${name} end at ${at} h${h}`, who, h, [[0, who, wind], [0.2, who, { type: 'tell', tell: 'guard', seconds: 3 }], [at, who, { type: 'end', result: 'lose' }]], at + END_FADE + DT * 3);
      ok(r.P.count(who) === 0, `${who} ${name}: poses left after end`);
    }
    // A new windup replacing one still coiling (a string of attacks).
    run(`${who} ${name} replaced at 0.6 h${h}`, who, h, [[0, who, wind], [0.6, who, { ...wind, impactIn: 0.8 }]], W_END(1.4));
  }
}
// Spin ticks: a hit every 0.16 s.
run('foe hit every 0.16 s', 'foe', 1, Array.from({ length: 8 }, (_, i) => [0.1 + i * 0.16, 'foe', hitOn('foe', { crit: i % 2 === 0 })]), 2.5);
// A hold released mid-fade by the end.
run('foe guard then end during its release', 'foe', 1, [[0, 'foe', { type: 'tell', tell: 'guard', seconds: 0.5 }], [0.6, 'foe', { type: 'end', result: 'win' }]], 1.5);

// ---- 5. allocation ----
{
  const P = makePoses(C);
  P.size('foe', 1);
  P.event('foe', { type: 'tell', tell: 'guard', seconds: 5 }, 0);
  P.event('foe', { type: 'windup', side: 'foe', tell: 'dash', impactIn: 4 }, 0);
  P.event('foe', { type: 'tell', tell: 'enrage' }, 0.5);
  const out = makeOut();
  // The caller's own doubles must not be counted: a double computed in the loop (or read from a
  // double-only array) is boxed afresh to pass it into sample(). The staging passes a stored clock
  // value, already boxed; here the times come from an array of tagged elements, likewise. The
  // first runs include the JIT compiling; the best of 12 is the steady state.
  const ts = Array.from({ length: 64 }, (_, i) => 0.5 + i * 1e-4);
  ts.push({}); ts.pop();
  const loop = (n) => { let same = true; for (let i = 0; i < n; i += 1) same = P.sample('foe', ts[i & 63], out) === out && same; return same; };
  let grew = Infinity, same = true;
  for (let k = 0; k < 12; k += 1) {
    globalThis.gc();
    const before = process.memoryUsage().heapUsed;
    same = loop(10000) && same;
    grew = Math.min(grew, process.memoryUsage().heapUsed - before);
  }
  ok(same, 'alloc: sample() must return the out it was given');
  ok(grew <= C.test.allocBytes, `alloc: 10000 samples grew the heap ${grew} bytes (allowed ${C.test.allocBytes})`);
  ok(P.count('foe') === 3, `alloc: the case should keep 3 poses playing (${P.count('foe')})`);
  console.log(`alloc: 10000 samples with 3 poses playing, heap grew ${grew} bytes, out reused: ${same}`);
}

// ---- 6. peak table ----
const f2 = (x) => (Math.abs(x) < 5e-4 ? '0' : x.toFixed(2));
const range = (s, c) => (s.min[c] === s.max[c] ? f2(s.min[c]) : `${f2(s.min[c])}..${f2(s.max[c])}`);
console.log(`\nPeaks at height ${C.test.sizes[1]} m (unit ${makePoses(C).unit('ally').toFixed(2)} m at the default; lift/fwd/side in m, angles rad), windups 1 s:`);
console.log('pose'.padEnd(26) + ['lift', 'pitch', 'roll', 'yaw', 'squash', 'stretch', 'fwd', 'side'].map((c) => c.padStart(12)).join('') + '  worst step');
for (const [name, r] of peaks) console.log(name.padEnd(26) + CH.map((c) => range(r.stats, c).padStart(12)).join('') + `  ${(100 * r.worst).toFixed(0)}%`);

// ---- 7. seeded fights from the real core ----
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const live = J('live.json');
const mods = { foes: J('live-foes.json'), moves: J('live-moves.json'), controls: J('live-controls.json') };
function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A plain seeded player: a random ready move every 0.5 s, half the parryable zones parried, a third of the rest stepped out of after the lock. */
function bot(rng) {
  const me = { x: 0, z: 0 };
  let seen = null, plan = null, next = 0;
  return (F) => {
    const out = { apprentice: me, command: null, parryAt: null };
    const z = F.threat(), t = F.time;
    if (z && z.id !== seen) { seen = z.id; const r = rng(); plan = z.parryable && r < 0.5 ? { k: 'parry', at: z.impact - 0.04 + (rng() - 0.5) * 0.12 } : r < 0.8 ? { k: 'walk', dir: rng() < 0.5 ? 1 : -1, until: z.impact + 0.2, id: z.id } : null; }
    if (plan?.k === 'parry' && t >= plan.at) { out.parryAt = t; plan = null; }
    if (plan?.k === 'walk') {
      if (t > plan.until) plan = null;
      else if (z && z.locked && t >= z.lockAt + 0.35) { const dx = F.foe.at.x - me.x, dz = F.foe.at.z - me.z, l = Math.hypot(dx, dz) || 1; me.x += (-dz / l) * plan.dir * 3.6 * DT; me.z += (dx / l) * plan.dir * 3.6 * DT; }
    }
    if (t >= next && !F.ally.act) { next = t + 0.5; const ready = F.ally.cool.map((c, i) => i).filter((i) => F.ally.cool[i] <= 0); if (ready.length) out.command = ready[Math.floor(rng() * ready.length)]; }
    if (t > 3 && rng() < 0.002) out.surge = t;
    return out;
  };
}

const fightLog = [];
const seen = {};
for (const temperament of C.test.fights.temperaments) for (const seed of C.test.fights.seeds) for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
  const rng = mulberry(seed);
  const F = new LiveFight({ roster, rules, live, ...mods, ally: roster.create(starter, live.allyLevel), foe: roster.create(live.foe, live.foeLevel), temperament, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng });
  const decide = bot(mulberry(seed * 31 + 7));
  const P = makePoses(C);
  const [ha, hf] = C.test.fights.sizes;
  P.size('ally', ha); P.size('foe', hf);
  const tag = `fight ${temperament ?? 'basic'} ${starter} seed ${seed}`;
  const o = { ally: makeOut(), foe: makeOut() }, prev = { ally: null, foe: null };
  let worst = 0, n = 0, foeHitMovedAlly = 0, foeHits = 0;
  const recent = [];
  // A failure names the events of the last 0.3 s, so a jump can be traced to what overlapped.
  const frames = (side, t, h) => { P.sample(side, t, o[side]); worst = Math.max(worst, frame(P, side, t, o[side], prev[side], `${tag} ${side} [${recent.filter((r) => r.t > t - 0.3).map((r) => `${r.type}${r.side ? ':' + r.side : ''}@${r.t.toFixed(2)}`).join(' ')}]`, null, h)); prev[side] = { ...o[side] }; };
  while (!F.over && F.time < C.test.fights.maxTime) {
    const evs = F.step(DT, decide(F));
    for (const e of evs) {
      seen[e.type] = (seen[e.type] ?? 0) + 1;
      if (!['command', 'bond', 'chain', 'lock', 'aura', 'aura-end', 'surge-empty', 'read', 'parry-press'].includes(e.type)) { recent.push({ type: e.type + (e.style ? '/' + e.style : '') + (e.tell ? '/' + e.tell : ''), side: e.side, t: F.time }); if (recent.length > 30) recent.shift(); }
      n += 1;
      const before = P.count('ally');
      P.event('ally', e, F.time);
      P.event('foe', e, F.time);
      if (e.type === 'hit' && e.side === 'foe') { foeHits += 1; if (P.count('ally') > before || P.count('ally') > 0) foeHitMovedAlly += 1; }
    }
    frames('ally', F.time, ha); frames('foe', F.time, hf);
  }
  // The staging's pose clock keeps running after the fight ends (F.time stops).
  let t = F.time;
  const stop = t + (F.over ? END_FADE : longest + holdLongest) + DT * 3;
  while (t < stop) { t += DT; frames('ally', t, ha); frames('foe', t, hf); }
  if (F.over) {
    ok(atRest(o.ally) && atRest(o.foe), `${tag}: not at rest ${END_FADE} s after the end (${JSON.stringify(o)})`);
    ok(P.count('ally') === 0 && P.count('foe') === 0, `${tag}: poses still playing after the end`);
  }
  ok(foeHits === 0 || foeHitMovedAlly === foeHits, `${tag}: ${foeHits - foeHitMovedAlly} foe hits left the ally's pose alone`);
  fightLog.push(`${tag.padEnd(40)} ${String(F.over ?? 'timeout').padEnd(8)} ${F.time.toFixed(1).padStart(6)} s  ${String(n).padStart(4)} events  worst step ${(100 * worst).toFixed(0)}%`);
}
console.log('\nSeeded fights (every event fed to both sides, sampled each step; ally 0.45 m, foe 1.3 m):');
for (const l of fightLog) console.log(l);
console.log('event types fed:', Object.entries(seen).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));

console.log(`\n${checks} checks, ${failures.length ? `${failures.length} FAILED:\n- ${failures.join('\n- ')}` : 'all passed.'}`);
process.exit(failures.length ? 1 : 0);

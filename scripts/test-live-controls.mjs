// Tests the apprentice's live-fight actions (src/battle/live/controls.js): roll, Seal Card, recall,
// and that a fight with none of them plays exactly as before.
//   node scripts/test-live-controls.mjs
//   SIM_FIGHTS=400 (default)  fights per row for the sim A/B below
//   SIM_BASELINE=<a saved node scripts/sim-live.mjs output>  also compare against that (only valid while
//                no other live module, live.json or sim-live.mjs has changed since it was saved)
// The sim A/B runs node scripts/sim-live.mjs twice on this tree - as is, and with a module hook that
// swaps src/battle/live/controls.js for an empty one - and requires byte-identical output, for the
// basic brain and for one temperament per foe archetype.
// Prints PASS/FAIL per assertion and exits non-zero on any failure.
import fs from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const live = J('live.json');
const controls = J('live-controls.json');
const mods = { foes: J('live-foes.json'), moves: J('live-moves.json'), controls };
const DT = 1 / 60;
// The basic brain and one temperament per foe archetype (live-foes.json archetypes), when there are any.
const ARCH = mods.foes.archetypes ?? {};
const TEMPERAMENTS = [null, ...[...new Set(Object.values(ARCH))].map((b) => Object.keys(ARCH).find((t) => ARCH[t] === b))];

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const make = (o = {}) => new LiveFight({ roster, rules, live, ...mods, ally: roster.create(o.starter ?? 'zephling', live.allyLevel), foe: roster.create(live.foe, live.foeLevel), allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng: mulberry(o.seed ?? 7), ...o.extra });

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); if (!ok) failed += 1; };
const me = { x: 0, z: 0 };
const run = (F, seconds, extra = () => ({})) => { const ev = []; const end = F.time + seconds; while (F.time < end - 1e-9 && !F.over) ev.push(...F.step(DT, { apprentice: me, ...extra(F) })); return ev; };
// A foe zone on the apprentice, landing `inS` from now (the basic brain never aims at him).
const onHim = (F, inS) => F.telegraph({ owner: 'foe', shape: 'circle', x: me.x, z: me.z, r: 1.5, targets: ['apprentice'], impact: F.time + inS, lockAt: F.time, move: F.move('tackle') });

// --- Roll ---
{
  const F = make();
  run(F, 0.5);
  const z = onHim(F, 0.25);
  const pressAt = F.time + DT;
  const ev = F.step(DT, { apprentice: me, roll: pressAt });
  check('roll: emits a roll event', ev.some((e) => e.type === 'roll'));
  check('roll: invulnerable for roll.invulnerable s', Math.abs(F.app.iUntil - (pressAt + controls.roll.invulnerable)) < 1e-9, `iUntil ${F.app.iUntil.toFixed(3)} press ${pressAt.toFixed(3)}`);
  check('roll: F.app.roll gives the staging a direction and distance', !!F.app.roll && Math.abs(Math.hypot(F.app.roll.dir.x, F.app.roll.dir.z) - 1) < 1e-9 && F.app.roll.distance === controls.roll.distance);
  const after = run(F, 0.4);
  check('roll: a zone landing inside it does not knock him down', after.some((e) => e.type === 'evaded' && e.zone === z.id) && !after.some((e) => e.type === 'knockdown') && F.app.downUntil === 0);
}
{
  const F = make();
  run(F, 0.5);
  F.step(DT, { apprentice: me, roll: F.time + DT });
  run(F, controls.roll.invulnerable + 0.05);
  onHim(F, 0.1);
  const ev = run(F, 0.2);
  check('roll: a zone landing after it ends knocks him down', ev.some((e) => e.type === 'knockdown') && F.app.downUntil > F.time);
  const iBefore = F.app.iUntil;
  const r = F.step(DT, { apprentice: me, roll: F.time + DT });
  check('roll: refused while knocked down', r.some((e) => e.type === 'refused' && e.action === 'roll' && e.reason === 'down') && !r.some((e) => e.type === 'roll') && F.app.iUntil === iBefore);
}
{
  // A zone landing after the invulnerable part but before the roll's end knocks him down and ends the roll.
  const F = make();
  run(F, 0.5);
  F.step(DT, { apprentice: me, roll: F.time + DT });
  onHim(F, (controls.roll.invulnerable + controls.roll.seconds) / 2);
  const ev = run(F, controls.roll.seconds);
  check('roll: a knockdown during the roll ends it (F.app.roll cleared)', ev.some((e) => e.type === 'knockdown') && F.app.roll === null, `invulnerable ${controls.roll.invulnerable} s of a ${controls.roll.seconds} s roll`);
}
{
  const F = make();
  run(F, 0.5);
  F.step(DT, { apprentice: me, roll: F.time + DT });
  run(F, controls.roll.cooldown * 0.5);
  const iBefore = F.app.iUntil;
  const r = F.step(DT, { apprentice: me, roll: F.time + DT });
  check('roll: refused on cooldown', r.some((e) => e.type === 'refused' && e.action === 'roll' && e.reason === 'cooling') && F.app.iUntil === iBefore);
  run(F, controls.roll.cooldown);
  const ok = F.step(DT, { apprentice: me, roll: F.time + DT });
  check('roll: ready again after its cooldown', ok.some((e) => e.type === 'roll'));
}
{
  const F = make();
  const at = { x: 0, z: 0 };
  for (let i = 0; i < 10; i += 1) { at.z += 0.05; F.step(DT, { apprentice: { ...at } }); }
  F.step(DT, { apprentice: { ...at }, roll: F.time + DT });
  check('roll: goes the way he last moved', F.app.roll && F.app.roll.dir.z > 0.99, JSON.stringify(F.app.roll?.dir));
  run(F, controls.roll.cooldown);
  F.step(DT, { apprentice: { ...at }, roll: F.time + DT, rollDir: { x: 3, z: 0 } });
  check('roll: input.rollDir wins when given', F.app.roll && F.app.roll.dir.x > 0.99, JSON.stringify(F.app.roll?.dir));
}

// --- Seal Card ---
{
  const F = make();
  run(F, 0.2);
  const C = F.controls;
  const at = (share) => { F.foe.hp = Math.max(1, Math.round(F.foe.maxHp * share)); return C.view().seal.chance; };
  const G = controls.seal;
  const full = at(1), gate = at(G.below), mid = at(G.below - G.ramp / 2), low = at(G.below - G.ramp - 0.01), last = at(0);
  check('seal: no catch at or above the HP gate (seal.below), and the HUD view says too strong', full === 0 && gate === 0 && C.view().seal.tooStrong === false && (at(1), C.view().seal.tooStrong === true), `full ${full} at the gate ${gate}`);
  check('seal: under the gate the chance ramps up, then rises as the foe HP falls', mid > 0 && mid < low && low < last, `half-ramp ${mid.toFixed(3)} below the ramp ${low.toFixed(3)} 1 hp ${last.toFixed(3)}`);
  // Too strong: a throw that cannot catch draws no random number, says so, costs the cooldown, riles the foe.
  F.foe.hp = F.foe.maxHp;
  let draws = 0;
  F.rng = () => { draws += 1; return 0; };
  const strong = F.step(DT, { apprentice: me, seal: F.time + DT });
  const es = strong.find((x) => x.type === 'seal');
  check("seal: above the gate the throw is 'tooStrong', no catch roll, cooldown paid, foe riled", es && !es.caught && es.tooStrong === true && es.chance === 0 && draws === 0 && !F.over && C.view().seal.cool > 0 && F.foe.buffs.some((b) => b.stat === G.missFoeBuff.stat && b.until > F.time), JSON.stringify(es));
  F.foe.buffs = [];
  F.rng = mulberry(5);
  run(F, G.cooldown);
  const share = G.below - G.ramp - 0.05;
  const want = at(share);
  F.rng = () => 0.999;
  const miss = F.step(DT, { apprentice: me, seal: F.time + DT });
  const e = miss.find((x) => x.type === 'seal');
  check('seal: a miss under the gate is shaken off, fight goes on, foe riled', e && !e.caught && !e.tooStrong && Math.abs(e.chance - want) < 1e-9 && !F.over && F.foe.buffs.some((b) => b.stat === controls.seal.missFoeBuff.stat && b.until > F.time));
  F.rng = () => 0;
  const cool = F.step(DT, { apprentice: me, seal: F.time + DT });
  check('seal: refused on cooldown', cool.some((x) => x.type === 'refused' && x.action === 'seal' && x.reason === 'cooling') && !F.over);
  F.rng = mulberry(3);
  run(F, controls.seal.cooldown);
  F.rng = () => 0;
  F.foe.hp = Math.round(F.foe.maxHp * 0.2);
  const hit = F.step(DT, { apprentice: me, seal: F.time + DT });
  check("seal: a catch ends the fight 'sealed'", hit.some((x) => x.type === 'seal' && x.caught) && F.over === 'sealed' && hit.some((x) => x.type === 'end' && x.result === 'sealed'));
}
{
  const F = make();
  run(F, 0.2);
  F.app.downUntil = F.time + 1;
  const r = F.step(DT, { apprentice: me, seal: F.time + DT });
  check('seal: refused while knocked down', r.some((x) => x.type === 'refused' && x.action === 'seal' && x.reason === 'down') && !r.some((x) => x.type === 'seal'));
}

// --- Recall ---
{
  const F = make();
  run(F, 1.5);
  F.step(DT, { apprentice: me, command: 0 });
  check('recall: setup - the creature is on a move', !!F.ally.act);
  const before = F.statMult(F.ally, controls.recall.guard.stat);
  const ev = F.step(DT, { apprentice: me, recall: true });
  check('recall: the move is dropped', !F.ally.act && ev.some((e) => e.type === 'break-off' && e.reason === 'recall'));
  check('recall: the creature guards', ev.some((e) => e.type === 'recall') && F.statMult(F.ally, controls.recall.guard.stat) > before, `${controls.recall.guard.stat} x${F.statMult(F.ally, controls.recall.guard.stat).toFixed(2)}`);
  run(F, controls.recall.guard.seconds + 0.05);
  check('recall: the guard wears off', F.statMult(F.ally, controls.recall.guard.stat) === before);
  const again = F.step(DT, { apprentice: me, recall: true });
  check('recall: refused on cooldown', again.some((e) => e.type === 'refused' && e.action === 'recall' && e.reason === 'cooling'));
}
{
  // Recalled 0.2-0.4 s after the creature reaches its target (wind-up, a lunge passing through...),
  // for every slot: afterwards it is not stuck (no ghost, bodies apart) and takes a new order.
  for (let slot = 0; slot < 4; slot += 1) for (const late of [0.2, 0.4]) {
    const F = make({ seed: 11 + slot });
    run(F, 1.5);
    F.step(DT, { apprentice: me, command: slot });
    for (let t = 0; F.ally.act && F.ally.act.phase === 'approach' && t < 5; t += DT) F.step(DT, { apprentice: me });
    const phase = F.ally.act?.phase ?? 'done';
    run(F, late);
    const was = F.ally.act?.phase ?? 'done';
    const ev = F.step(DT, { apprentice: me, recall: true });
    run(F, 1);
    const a = F.ally, f = F.foe, gap = Math.hypot(a.at.x - f.at.x, a.at.z - f.at.z);
    const ready = a.cool.findIndex((c) => c <= 0);
    const next = ready < 0 ? [] : F.step(DT, { apprentice: me, command: ready });
    check(`recall: slot ${slot} (${F.move(a.kit[slot]).name}) +${late} s into '${phase}' (was '${was}') leaves a working creature`, !a.ghost && gap >= a.rad + f.rad - 1e-6 && (ready < 0 || next.some((e) => e.type === 'command')) && (was === 'done' || ev.some((e) => e.type === 'break-off' && e.reason === 'recall')), `ghost ${!!a.ghost}, gap ${gap.toFixed(2)} m, new order ${ready < 0 ? 'none ready' : next.some((e) => e.type === 'command')}`);
  }
}

// --- A missing section turns that action off (other tests build fights with controls = {}) ---
{
  const F = make({ extra: { controls: {} } });
  let threw = false, ev = [];
  try { ev = F.step(DT, { apprentice: me, roll: DT, seal: DT, recall: true }); } catch { threw = true; }
  check('no data: roll/seal/recall do nothing and never throw', !threw && !ev.some((e) => ['roll', 'seal', 'recall', 'refused'].includes(e.type)) && F.app.iUntil === 0);
}

// --- No input = the fight plays exactly as before ---
// In-process A/B: the same fights with these controls and with an empty step(), event by event.
{
  let me2 = { x: 0, z: 0 };
  const bot = (seed) => { const rng = mulberry(seed); let next = 0; return (F) => { const out = {}; if (F.time >= next && !F.ally.act) { next = F.time + 0.6; out.command = Math.floor(rng() * 4); } const z = F.threat(); if (z && z.impact - F.time < DT && rng() < 0.4) out.parryAt = F.time; if (z && z.locked && rng() < 0.02) me2.x += 0.1; return out; }; };
  const play = (seed, stub, temperament) => {
    me2 = { x: 0, z: 0 };
    const F = make({ seed, starter: ['cinderlet', 'tuskit', 'zephling'][seed % 3], extra: { temperament } });
    if (stub) F.controls = { step() {} };
    const b = bot(seed + 1); const log = [];
    while (!F.over && F.time < 240) { const inp = b(F); log.push(...F.step(DT, { apprentice: { ...me2 }, ...inp })); }
    return JSON.stringify({ log, over: F.over, t: F.time, a: F.ally.hp, f: F.foe.hp, app: F.app });
  };
  for (const temp of TEMPERAMENTS) {
    let same = 0; const N = 30;
    for (let s = 0; s < N; s += 1) if (play(s, false, temp) === play(s, true, temp)) same += 1;
    check(`no input (${temp ?? 'basic brain'}): fights identical event by event to an empty controls step`, same === N, `${same}/${N}`);
  }
}
// The real sim on this tree, with these controls and with controls.js swapped for an empty one.
const SIM = fileURLToPath(new URL('./sim-live-legacy.mjs', import.meta.url));
const hook = (body) => `data:text/javascript,import{registerHooks}from'node:module';registerHooks({resolve(s,c,n){const r=n(s,c);return r.url.endsWith('/live/controls.js')?{url:'data:text/javascript,export function makeControls(){${body}}',shortCircuit:true}:r;}});`;
const sim = (args, env) => { const e = { ...process.env, ...env }; if (!env.TEMPERAMENT) delete e.TEMPERAMENT; return spawnSync(process.execPath, [...args, SIM], { encoding: 'utf8', maxBuffer: 1 << 26, env: e }); };
{
  // The hook must really swap the module: one that throws has to break the sim.
  const probe = sim(['--import', hook("throw new Error('stub-probe')")], { FIGHTS: '1' });
  check('sim A/B: the module hook really replaces controls.js', probe.status !== 0 && /stub-probe/.test(probe.stderr));
}
for (const temp of TEMPERAMENTS) {
  const env = { FIGHTS: process.env.SIM_FIGHTS ?? '400', ...(temp ? { TEMPERAMENT: temp } : {}) };
  const a = sim([], env), b = sim(['--import', hook('return{step(){}}')], env);
  const sameEnv = !temp || a.stdout.includes(`temperament ${temp}`);
  check(`no input (${temp ?? 'basic brain'}): node scripts/sim-live-legacy.mjs output byte-identical with an empty controls.js`, a.status === 0 && b.status === 0 && sameEnv && a.stdout.length > 0 && a.stdout === b.stdout, `${a.stdout.length} vs ${b.stdout.length} bytes, FIGHTS=${env.FIGHTS}`);
}
// Against a run saved earlier.
if (process.env.SIM_BASELINE) {
  const base = fs.readFileSync(process.env.SIM_BASELINE, 'utf8');
  const r = sim([], { FIGHTS: process.env.SIM_FIGHTS ?? '400' });
  const same = r.stdout === base;
  check('no input: node scripts/sim-live-legacy.mjs output byte-identical to the saved baseline', same, same ? `${base.length} bytes` : `got ${r.stdout.length} bytes vs ${base.length}; stale if other modules or sim-live.mjs changed since it was saved`);
} else console.log('SKIP  sim-live against a saved baseline (set SIM_BASELINE)');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);

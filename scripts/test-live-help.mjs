// Checks src/ui/liveHelp.js (first-fight coaching for the live fight) in Node, no browser:
// (1) a scripted event stream: the right tip per trigger, keys from the live bindings (and a
// remap), never on screen inside the answer window, seen only after readSeconds on screen, once
// per save, cut-short tips come back next fight, skipIf drops a tip unseen, stale tips dropped;
// (2) seeded fights from the real core (src/battle/live.js) with a plain bot, every event and
// F.view() fed in: never visible within quietBefore of an impact, and every zone tip reached.
//   node scripts/test-live-help.mjs
import fs from 'fs';

const { LiveHelp } = await import('../src/ui/liveHelp.js');
const { LiveFight } = await import('../src/battle/live.js');
const { Roster } = await import('../src/game/monster.js');

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const TIPS = J('live-tips.json');
const live = J('live.json');
const controls = J('controls.json');
const DT = 1 / 60;
let fails = 0, checks = 0;
const ok = (c, msg) => { checks += 1; if (!c) { fails += 1; console.log(`FAIL ${msg}`); } };

const makeGame = () => ({ input: { bindings: JSON.parse(JSON.stringify(controls.actions)) }, flags: {} });
const zone = (id, left, parryable, targets = ['ally']) => ({ id, owner: 'foe', shape: 'circle', parryable, targets, left, locked: left <= TIPS.quietBefore });
const view = (zones = [], o = {}) => ({ ally: { name: 'Zephling', hp: 40, maxHp: 40 }, foe: { name: 'Bramblehog', hp: o.foeHp ?? 40, maxHp: 40 }, zones, bond: o.bond ?? 0, bondMax: 100, controls: { seal: { cool: 0, chance: 0.2 } } });

// Runs `seconds` of frames; zones count down. Checks the quiet rule on every frame.
function run(h, seconds, zones = [], o = {}, onFrame) {
  for (let t = 0; t < seconds; t += DT) {
    for (const z of zones) { z.left -= DT; z.locked = z.left <= TIPS.quietBefore; }
    const live = zones.filter((z) => z.left > -0.07);
    const v = view(live, o);
    h.update(DT, v);
    const near = live.some((z) => z.left <= TIPS.quietBefore);
    ok(!(near && h.current), `tip ${h.current} on screen ${Math.min(...live.map((z) => z.left)).toFixed(2)} s before an impact`);
    onFrame?.(v);
  }
}

// ---- 1. scripted ----
{
  const g = makeGame();
  const h = new LiveHelp(g, null, TIPS, live);
  run(h, 1);
  ok(h.current === null && h.queue.length === 0, 'something showed with nothing happening');

  // A parryable jab, 1.0 s telegraph: too short to start (startClear) or read before it lands.
  const jab = zone(1, 1.0, true);
  h.event({ type: 'windup', side: 'foe', id: 'tackle', impactIn: 1.0 }, view([jab]));
  ok(h.queue[0]?.tip.id === 'parry', `parry tip not queued on the first parryable zone (${h.queue.map((q) => q.tip.id)})`);
  run(h, 1.0, [jab]);
  ok(!g.flags.liveTipsSeen?.parry, 'parry tip marked seen before it was readable');
  // It lands with no press: the missed-parry tip queues behind it.
  h.event({ type: 'hit', side: 'foe', id: 'tackle', zone: 1, grade: null, amount: 5, hp: 35, maxHp: 40 }, view([]));
  ok(h.queue.some((q) => q.tip.id === 'parryMissed'), 'no missed-parry tip after an unpressed parryable hit');
  run(h, 0.2);
  ok(h.current === 'parry', `parry tip not shown after the impact (current ${h.current})`);
  ok(/Space/.test(h.text) && /Zephling/.test(h.text), `parry text lacks the key or name: "${h.text}"`);
  run(h, TIPS.readSeconds * 0.5);
  ok(!g.flags.liveTipsSeen?.parry, 'seen after half the read time');
  // A second zone interrupts it before it is read: hidden, back to the front, time kept.
  const z2 = zone(2, TIPS.quietBefore + 0.1, true);
  run(h, 0.15, [z2]);
  ok(h.current === null && h.queue[0]?.tip.id === 'parry', 'interrupted tip not hidden / not back at the front');
  ok(!g.flags.liveTipsSeen?.parry, 'interrupted tip marked seen');
  run(h, 0.8, [z2]);   // it lands (parried this time - but the parry tip is on screen already, so it stays)
  h.event({ type: 'hit', side: 'foe', zone: 2, grade: 'resonant', amount: 2, hp: 33, maxHp: 40 }, view([]));
  ok(!h.queue.some((q) => q.tip.id === 'parryMissed'), 'missed-parry tip kept after the player parried');
  run(h, TIPS.readSeconds * 0.6);
  ok(g.flags.liveTipsSeen?.parry === true, 'parry tip not seen after readSeconds on screen across the interruption');
  run(h, TIPS.seconds + TIPS.gap + 0.1);
  ok(h.current === null, 'tip stayed longer than seconds');

  // Unparryable lane that also catches the apprentice.
  const lane = zone(3, 1.4, false, ['ally', 'apprentice']);
  h.event({ type: 'windup', side: 'foe' }, view([lane]));
  run(h, 0.05, [lane]);
  ok(h.current === 'stepOut', `step-out tip not shown with 1.4 s to go (current ${h.current})`);
  ok(/Shift/.test(h.text), `step-out text lacks the roll key: "${h.text}"`);
  run(h, 1.4, [lane]);
  h.event({ type: 'knockdown', side: 'foe', zone: 3, seconds: 1 }, view([]));
  run(h, TIPS.seconds + TIPS.gap + 0.2);
  ok(g.flags.liveTipsSeen?.stepOut, 'step-out tip not seen');
  ok(h.current === 'knockdown', `knockdown tip not next (current ${h.current})`);
  run(h, TIPS.seconds + TIPS.gap + 0.1);

  // Your own strike (styled windup) -> Resonance; support moves do not count.
  h.event({ type: 'windup', side: 'ally', style: 'support', impactIn: 0.4 }, view());
  ok(!h.queue.length, 'Resonance tip on a support move');
  h.event({ type: 'windup', side: 'ally', style: 'lunge', impactIn: 0.4 }, view());
  run(h, 0.1);
  ok(h.current === 'resonance', `resonance tip not shown (current ${h.current})`);
  run(h, TIPS.seconds + TIPS.gap + 0.1);

  // Bond full -> Surge (E); spent before it showed -> dropped unseen.
  h.event({ type: 'bond', bond: 100, bondMax: 100, full: true, why: 'resonance' }, view([], { bond: 100 }));
  const busy = zone(9, 0.5, true);
  run(h, 0.3, [busy], { bond: 100 });
  h.event({ type: 'surge', side: 'ally' }, view([], { bond: 0 }));
  run(h, 1, [], { bond: 0 });
  ok(!g.flags.liveTipsSeen?.surge && h.current !== 'surge', 'surge tip shown or seen after the player already surged');

  // Foe low -> Seal Card (Q).
  run(h, 0.1, [], { foeHp: 10 });
  ok(h.current === 'seal' && /Q/.test(h.text), `seal tip missing or lacks Q: ${h.current} "${h.text}"`);
  run(h, TIPS.seconds, [], { foeHp: 10 });
  ok(g.flags.liveTipsSeen?.seal, 'seal tip not seen');

  // The fight ends while the missed-parry tip has never had its turn: it stays unseen.
  h.event({ type: 'end', result: 'win' }, view());
  ok(h.current === null && h.queue.length === 0, 'tips still up after the end');
  h.exit();

  // ---- fight 2: once only, the remap, the surge tip that was skipped comes back ----
  g.input.bindings.jump = ['KeyF', 'Pad0'];
  g.input.bindings.sprint = ['KeyV', 'Pad10'];
  const j2 = zone(20, 2.0, true);
  h.event({ type: 'windup', side: 'foe' }, view([j2]));
  ok(!h.queue.some((q) => q.tip.id === 'parry'), 'parry tip queued again after it was seen');
  run(h, 2.1, [j2]);
  h.event({ type: 'hit', side: 'foe', zone: 20, grade: 'early', amount: 5, hp: 35, maxHp: 40 }, view([]));
  run(h, 0.1);
  ok(h.current === 'parryEarly' && /\bF\b/.test(h.text), `early tip missing or lacks the remapped key: ${h.current} "${h.text}"`);
  run(h, TIPS.seconds + TIPS.gap);
  h.event({ type: 'bond', bond: 100, bondMax: 100, full: true, why: 'resonance' }, view([], { bond: 100 }));
  run(h, 0.1, [], { bond: 100 });
  ok(h.current === 'surge' && /\bE\b/.test(h.text), `surge tip not back in the next fight: ${h.current} "${h.text}"`);
  // Exit before readSeconds: still unseen, comes back in fight 3.
  run(h, TIPS.readSeconds * 0.5, [], { bond: 100 });
  h.exit();
  ok(!g.flags.liveTipsSeen.surge && h.current === null, 'surge seen though cut short by the exit');
  h.event({ type: 'bond', full: true, why: 'resonance' }, view([], { bond: 100 }));
  run(h, TIPS.readSeconds + 0.1, [], { bond: 100 });
  ok(g.flags.liveTipsSeen.surge, 'surge tip did not return and finish in fight 3');
  ok(new Set(h.shown).size === h.shown.length, `a tip was shown twice: ${h.shown}`);
  // parryMissed was never displayed: it is the only tip the save does not have.
  const unseen = TIPS.tips.map((t) => t.id).filter((id) => !g.flags.liveTipsSeen[id]);
  ok(unseen.join() === 'parryMissed', `unexpected unseen set: ${unseen}`);
  h.exit();
}

// ---- 2. real fights ----
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const mods = { foes: J('live-foes.json'), moves: J('live-moves.json'), controls: J('live-controls.json') };
function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// A careless player: random moves, parries a third of rings (often early), never rolls - so the misses come up.
function bot(rng) {
  const me = { x: 0, z: 0 };
  let seen = null, plan = null, next = 0;
  return (F) => {
    const out = { apprentice: me, command: null, parryAt: null };
    const z = F.threat(), t = F.time;
    if (z && z.id !== seen) { seen = z.id; plan = z.parryable && rng() < 0.35 ? { at: z.impact - 0.05 - rng() * 0.4 } : null; }
    if (plan && t >= plan.at) { out.parryAt = t; plan = null; }
    if (t >= next && !F.ally.act) { next = t + 0.6; const ready = F.ally.cool.map((c, i) => i).filter((i) => F.ally.cool[i] <= 0); if (ready.length) out.command = ready[Math.floor(rng() * ready.length)]; }
    if (F.foe.hp / F.foe.maxHp < 0.2 && rng() < 0.01) out.seal = t;
    if (F.bond >= F.bondMax && rng() < 0.01) out.surge = t;
    return out;
  };
}
const lines = [];
const g = makeGame();
const h = new LiveHelp(g, null, TIPS, live);
let fights = 0;
for (const temperament of [null, 'territorial', 'skittish', 'docile']) for (const seed of [1, 2, 3]) for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
  const rng = mulberry(seed);
  const F = new LiveFight({ roster, rules, live, ...mods, ally: roster.create(starter, live.allyLevel), foe: roster.create(live.foe, live.foeLevel), temperament, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng });
  const decide = bot(mulberry(seed * 31 + 7));
  let bad = 0, frames = 0, visible = 0, late = 0;
  const shownAt = [];   // fight times the card was up
  const startShown = h.shown.length;
  while (!F.over && F.time < 120) {
    const evs = F.step(DT, decide(F));
    const v = F.view();
    // The impacts as they really land (a bolt lands on contact, before its zone's impact time): no card in the 0.6 s before.
    for (const e of evs) if ((e.type === 'hit' || e.type === 'dodged' || e.type === 'knockdown' || e.type === 'evaded') && e.side === 'foe' && shownAt.some((t) => t >= F.time - TIPS.quietBefore && t < F.time)) late += 1;
    for (const e of evs) h.event(e, v);
    h.update(DT, v);
    frames += 1;
    if (h.current) { visible += 1; shownAt.push(F.time); if (shownAt.length > 120) shownAt.shift(); }
    if (h.current && v.zones.some((z) => LiveHelp.answers(z) && z.left <= TIPS.quietBefore)) bad += 1;
  }
  for (let t = 0; t < live.endHold; t += DT) h.update(DT, F.view());
  h.exit();
  fights += 1;
  ok(late === 0, `fight ${temperament ?? 'basic'} ${starter} ${seed}: tip on screen in the 0.6 s before ${late} landed foe attacks`);
  ok(bad === 0, `fight ${temperament ?? 'basic'} ${starter} ${seed}: tip on screen inside the answer window on ${bad} frames`);
  lines.push(`${String(temperament ?? 'basic').padEnd(12)} ${starter.padEnd(10)} seed ${seed}  ${String(F.over ?? 'timeout').padEnd(7)} ${F.time.toFixed(1).padStart(5)} s  tip frames ${String(visible).padStart(4)}  new seen: ${h.shown.slice(startShown).join(', ') || '-'}`);
}
console.log(lines.join('\n'));
const all = Object.keys(g.flags.liveTipsSeen ?? {});
for (const id of ['parry', 'stepOut', 'resonance', 'parryMissed']) ok(all.includes(id), `real fights never got the ${id} tip seen`);
console.log(`seen after ${fights} real fights: ${all.join(', ')}`);
console.log(fails ? `test-live-help: ${fails} of ${checks} checks FAILED` : `test-live-help: all ${checks} checks pass`);
process.exit(fails ? 1 : 0);

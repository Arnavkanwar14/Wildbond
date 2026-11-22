// Measures the live fight's camera on replayed sim fights, in Node: today's rule (liveMode.frame():
// yaw eased to live.json camera.yawOffset off the apprentice -> foe line, distance unchanged) against
// src/battle/live/framing.js frame(), with and without "reduced camera motion".
//   node scripts/check-framing.mjs                 (FIGHTS=24 per starter x bot, SEED=7)
//   TEMPERAMENT=territorial node scripts/check-framing.mjs   (another foe brain, live-foes.json)
// Each fight is played once by a bot and recorded (apprentice, creature, foe, zones per step); each
// camera rule then flies over the same recording. The camera is placed as src/actors/followCamera.js
// places it (focus = shoulder + velocity x lookAhead, position smoothed at positionSharpness, no
// terrain collision) and projected with a pinhole at render.json's fov on a 1600 x 755 viewport.
// Per frame: your creature COVERED (its screen box overlaps the apprentice's and he is nearer the
// camera; "half" = over half its box), BOTH fighters on screen (body middle inside the viewport, in
// front of the camera), and every live foe ZONE's centre on screen ("foe zone" = the brain's real
// zones, "side zone" = inert strips/circles the check throws away from the creature). Targets:
// covered < 5%, both fighters >= 95%, zones on screen whenever one is live. The pass/fail line
// judges zones once they are check.zoneReact s old (a zone thrown off screen needs the camera to
// turn first) and prints the exact missed-frame counts; the strict shares are the table's columns.
// Also printed: camera motion (mean and p99 yaw speed, reversals per minute) against today's.
// The projection (framing.js lookFrom) is sanity-checked at the start.
import fs from 'fs';
import { LiveFight } from '../src/battle/live.js';
import { Roster } from '../src/game/monster.js';
import { frame, lookFrom, overlap } from '../src/battle/live/framing.js';
import { centre } from '../src/battle/live/zones.js';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const roster = new Roster({ designs: { ...J('creatures.json').species, ...J('creatures-wild.json').species }, stats: J('species-stats.json'), moves: J('moves.json'), types: J('types.json'), progression: J('progression.json'), evolution: J('evolution.json') });
const rules = J('battle.json');
const live = J('live.json');
const camCfg = J('camera.json');
const render = J('render.json');
const LC = J('live-camera.json');
const mods = { foes: J('live-foes.json'), moves: J('live-moves.json'), controls: J('live-controls.json') };
const TEMPERAMENT = process.env.TEMPERAMENT ?? null;
const FOE = process.env.FOE ?? live.foe;
const FIGHTS = +(process.env.FIGHTS ?? 24);
const SEED = +(process.env.SEED ?? 7);
const DT = 1 / 60;
const MAX_T = 240;
const [VW, VH] = LC.check.viewport;
const V = { fov: render.fov, aspect: VW / VH, shoulderHeight: camCfg.shoulderHeight };
const BODY = LC.bodies;

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// --- Bots: sim-live.mjs's 'human' and 'strafe', plus 'roam' (a human who also wanders between rings,
// as play-testers do). Speeds and reaction times are sim-live's.
const LOCK_REACT = 0.33, SPREAD = 0.26, INPUT_LAG = 0.08, WALK = 3.6;
function makeBot(kind, rng) {
  const me = { x: 0, z: 0 };
  let seen = -1, plan = null, nextCmd = 0, wander = null;
  const side = (dir, F) => { const dx = F.foe.at.x - me.x, dz = F.foe.at.z - me.z, l = Math.hypot(dx, dz) || 1; me.x += (-dz / l) * dir * WALK * DT; me.z += (dx / l) * dir * WALK * DT; };
  return {
    me,
    decide(F) {
      const out = { command: null, parryAt: null, apprentice: me };
      const z = F.threat(), t = F.time;
      if (kind === 'strafe') side(1, F);
      else {
        if (z && z.start !== seen && t > z.start + 0.35) {
          seen = z.start; const r = rng();
          plan = r < 0.45 ? { k: 'walk', until: z.impact + 0.2, dir: rng() < 0.5 ? 1 : -1, react: LOCK_REACT + (rng() - 0.5) * SPREAD } : r < 0.85 ? { k: 'parry', at: z.impact - 0.05 + (rng() - 0.5) * 0.18 } : { k: 'ignore' };
        }
        if (plan?.k === 'walk') { if (z?.locked && plan.lockAt === undefined) plan.lockAt = t; if (t >= plan.until) plan = null; else if (plan.lockAt !== undefined && t >= plan.lockAt + plan.react + INPUT_LAG) side(plan.dir, F); }
        if (plan?.k === 'parry' && t >= plan.at) { out.parryAt = t; plan = null; }
        // roam: with no ring to answer, now and then walk 1-3 m somewhere within 8 m of the fight.
        if (kind === 'roam' && !z && !plan) {
          if (!wander && rng() < DT / 1.5) { const a = rng() * Math.PI * 2, d = 1 + rng() * 2; wander = { x: me.x + Math.sin(a) * d, z: me.z + Math.cos(a) * d }; if (Math.hypot(wander.x - F.centre.x, wander.z - F.centre.z) > 8) wander = { x: (me.x + F.centre.x) / 2, z: (me.z + F.centre.z) / 2 }; }
          if (wander) { const dx = wander.x - me.x, dz = wander.z - me.z, l = Math.hypot(dx, dz); if (l < 0.1) wander = null; else { me.x += (dx / l) * Math.min(l, WALK * DT); me.z += (dz / l) * Math.min(l, WALK * DT); } }
        } else if (z) wander = null;
      }
      if (t >= nextCmd && !F.ally.act) {
        nextCmd = t + (kind === 'strafe' ? 0 : 0.6);
        const v = F.view(); const busy = kind !== 'strafe' && z && z.impact - t < 0.9;
        const ready = v.moves.map((m, i) => i).filter((i) => v.moves[i].cool <= 0);
        if (!busy && ready.length) out.command = kind === 'strafe' ? ready[0] : ready[Math.floor(rng() * ready.length)];
      }
      return out;
    },
  };
}

// --- One recorded fight.
function record(starter, kind, seed) {
  const rng = mulberry(seed);
  const F = new LiveFight({ roster, rules, live, ...mods, ally: roster.create(starter, live.allyLevel), foe: roster.create(FOE, live.foeLevel), temperament: TEMPERAMENT, allyAt: { x: 1.4, z: 0 }, foeAt: { x: live.spawnAhead, z: 0 }, apprenticeAt: { x: 0, z: 0 }, rng });
  const bot = makeBot(kind, mulberry(seed * 31 + 1));
  const S = LC.check.sideZones;
  let nextSide = S.every, sideN = 0;
  const frames = [];
  while (!F.over && F.time < MAX_T) {
    // Inert zones (no targets) away from the creature: a strip thrown sideways from the foe, then a circle on the apprentice.
    if (F.time >= nextSide) {
      nextSide += S.every; sideN += 1;
      const dir = Math.atan2(F.foe.at.x - bot.me.x, F.foe.at.z - bot.me.z) + (sideN % 4 < 2 ? 1 : -1) * Math.PI / 2;
      F.telegraph(sideN % 2 ? { owner: 'foe', shape: 'strip', x: F.foe.at.x, z: F.foe.at.z, dir, length: S.length, width: S.width, targets: [], impact: F.time + S.life }
        : { owner: 'foe', shape: 'circle', x: bot.me.x, z: bot.me.z, r: S.r, targets: [], impact: F.time + S.life });
    }
    F.step(DT, bot.decide(F));
    const v = F.view();
    frames.push({ app: { ...bot.me }, ally: { x: F.ally.at.x, z: F.ally.at.z, rad: F.ally.rad }, foe: { x: F.foe.at.x, z: F.foe.at.z, rad: F.foe.rad }, zones: v.zones });
  }
  return { frames, start: (rng() - 0.5) * 2 * (LC.check.startSpread * Math.PI) / 180 };
}

// --- A camera rule flown over a recording, placed as followCamera.update() places it.
const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
function fly(rec, rule) {
  const f0 = rec.frames[0];
  const cam = { yaw: Math.atan2(f0.app.x - f0.foe.x, f0.app.z - f0.foe.z) + rec.start, pitch: camCfg.pitch, distance: camCfg.distance };
  let current = null, prev = f0.app;
  const m = { n: 0, covered: 0, half: 0, both: 0, zoneFrames: 0, zoneOn: 0, sideFrames: 0, sideOn: 0, lateFrames: 0, lateOn: 0, yawTravel: 0, reversals: 0, speeds: [] };
  let turning = 0;
  for (const fr of rec.frames) {
    const y0 = cam.yaw;
    if (rule === 'today') {
      const C = live.camera;
      const want = Math.atan2(fr.foe.x - fr.app.x, fr.foe.z - fr.app.z) + Math.PI + (C.yawOffset * Math.PI) / 180;
      cam.yaw += wrap(want - cam.yaw) * (1 - Math.exp(-C.rate * DT));
    } else {
      const r = frame({ apprentice: fr.app, ally: fr.ally, foe: fr.foe, zones: fr.zones, cam: { ...cam }, lookAgo: Infinity, reduced: rule === 'reduced', view: V }, LC, DT);
      if (r) Object.assign(cam, r);
    }
    const dy = wrap(cam.yaw - y0);
    m.speeds.push((Math.abs(dy) * 180) / Math.PI / DT);
    m.yawTravel += Math.abs(dy);
    if (Math.abs(dy) / DT > (LC.check.turnFrom * Math.PI) / 180) { const sg = Math.sign(dy); if (turning && sg !== turning) m.reversals += 1; turning = sg; }
    // followCamera.update(): focus, back vector, desired point, smoothing.
    const vel = { x: (fr.app.x - prev.x) / DT, z: (fr.app.z - prev.z) / DT };
    prev = fr.app;
    const focus = { x: fr.app.x + vel.x * camCfg.lookAhead, y: camCfg.shoulderHeight, z: fr.app.z + vel.z * camCfg.lookAhead };
    const cp = Math.cos(cam.pitch);
    const desired = { x: focus.x + Math.sin(cam.yaw) * cp * cam.distance, y: focus.y + Math.sin(cam.pitch) * cam.distance, z: focus.z + Math.cos(cam.yaw) * cp * cam.distance };
    if (!current) current = { ...desired };
    else { const k = 1 - Math.exp(-camCfg.positionSharpness * DT); for (const a of ['x', 'y', 'z']) current[a] += (desired[a] - current[a]) * k; }
    const c = lookFrom(current, focus, V);
    const me = c.box(fr.app, BODY.apprenticeRadius, BODY.apprenticeHeight);
    const ally = c.box(fr.ally, fr.ally.rad, BODY.allyHeight);
    const foe = c.box(fr.foe, fr.foe.rad, BODY.foeHeight);
    const on = (q) => q.depth > 0 && Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1;
    m.n += 1;
    const ov = ally.depth > me.depth && me.depth > 0 ? overlap(ally, me) : 0;
    if (ov > 0) m.covered += 1;
    if (ov > 0.5) m.half += 1;
    if (on(ally.mid) && on(foe.mid)) m.both += 1;
    const foeZones = fr.zones.filter((z) => z.owner === 'foe');
    const real = foeZones.filter((z) => z.targets.length), side = foeZones.filter((z) => !z.targets.length);
    const allOn = (zs) => zs.every((z) => { const p = centre(z); return on(c.project({ x: p.x, y: 0, z: p.z })); });
    if (real.length) { m.zoneFrames += 1; if (allOn(real)) m.zoneOn += 1; }
    const late = foeZones.filter((z) => z.of - z.left >= LC.check.zoneReact);
    if (late.length) { m.lateFrames += 1; if (allOn(late)) m.lateOn += 1; }
    if (side.length) { m.sideFrames += 1; if (allOn(side)) m.sideOn += 1; else for (const z of side) if (!allOn([z])) m[`miss_${z.shape}`] = (m[`miss_${z.shape}`] ?? 0) + 1; }
  }
  return m;
}

const rules3 = ['today', 'framing', 'reduced'];
const total = Object.fromEntries(rules3.map((r) => [r, { n: 0, covered: 0, half: 0, both: 0, zoneFrames: 0, zoneOn: 0, sideFrames: 0, sideOn: 0, lateFrames: 0, lateOn: 0, yawTravel: 0, reversals: 0, worstCover: 0, speedsAll: [] }]));
const byBot = {};
const p99 = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.floor(s.length * 0.99)] : 0; };
// Sanity of the projection both framing.js and this check use: the focus is the screen centre,
// a point to the camera's right is x > 0, a point above the focus is y > 0, a point behind is depth < 0.
{
  const yaw = 0.7, pitch = camCfg.pitch, d = camCfg.distance, A = { x: 2, z: -3 };
  const focus = { x: A.x, y: V.shoulderHeight, z: A.z };
  const pos = { x: focus.x + Math.sin(yaw) * Math.cos(pitch) * d, y: focus.y + Math.sin(pitch) * d, z: focus.z + Math.cos(yaw) * Math.cos(pitch) * d };
  const c = lookFrom(pos, focus, V);
  const f = c.project(focus), r = c.project({ x: focus.x + Math.cos(yaw), y: focus.y, z: focus.z - Math.sin(yaw) }), u = c.project({ ...focus, y: focus.y + 1 });
  const b = c.project({ x: pos.x + Math.sin(yaw), y: pos.y, z: pos.z + Math.cos(yaw) });
  const ok = Math.abs(f.x) < 1e-9 && Math.abs(f.y) < 1e-9 && r.x > 0 && Math.abs(r.y) < 1e-6 && u.y > 0 && Math.abs(u.x) < 1e-9 && b.depth < 0;
  console.log(`projection sanity: ${ok ? 'ok' : 'FAILED'} (focus ${f.x.toFixed(3)},${f.y.toFixed(3)}; groundRight x ${r.x.toFixed(3)}; up y ${u.y.toFixed(3)}; behind depth ${b.depth.toFixed(2)})`);
  if (!ok) process.exit(1);
}
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '  -  ');
for (const starter of ['cinderlet', 'tuskit', 'zephling']) {
  for (const kind of ['human', 'roam', 'strafe']) {
    for (let i = 0; i < FIGHTS; i += 1) {
      const rec = record(starter, kind, SEED * 1000 + i);
      for (const r of rules3) {
        const m = fly(rec, r);
        const T = total[r];
        for (const k of Object.keys(m)) T[k] = (T[k] ?? 0) + m[k];
        T.worstCover = Math.max(T.worstCover, m.covered / m.n);
        for (const v of m.speeds) T.speedsAll.push(v);
        const B = (byBot[`${kind}/${r}`] ??= { n: 0, covered: 0, both: 0, zoneFrames: 0, zoneOn: 0 });
        for (const k of Object.keys(B)) B[k] += m[k];
      }
    }
  }
}
console.log(`Live fight framing: ${FIGHTS} fights per starter x bot (human, roam, strafe), foe ${FOE} (${TEMPERAMENT ?? 'basic brain'}), fov ${V.fov} on ${VW}x${VH}, camera starts within +-${LC.check.startSpread} deg of behind him`);
console.log('rule      frames   covered  (half)  worst fight  both fighters  foe zone on  side zone on  zones after react  yaw deg/s  p99 deg/s  reversals/min');
for (const r of rules3) {
  const T = total[r];
  console.log(`${r.padEnd(8)} ${String(T.n).padStart(7)}  ${pct(T.covered, T.n).padStart(7)}  ${pct(T.half, T.n).padStart(6)}  ${`${(100 * T.worstCover).toFixed(1)}%`.padStart(11)}  ${pct(T.both, T.n).padStart(13)}  ${pct(T.zoneOn, T.zoneFrames).padStart(11)}  ${pct(T.sideOn, T.sideFrames).padStart(12)}  ${pct(T.lateOn, T.lateFrames).padStart(16)}  ${((T.yawTravel * 180) / Math.PI / (T.n * DT)).toFixed(1).padStart(9)}  ${p99(T.speedsAll).toFixed(0).padStart(9)}  ${((60 * T.reversals) / (T.n * DT)).toFixed(1).padStart(13)}`);
}
for (const r of rules3) { const T = total[r]; console.log(`${r} missed frames: foe zones ${T.zoneFrames - T.zoneOn} of ${T.zoneFrames}, side zones ${T.sideFrames - T.sideOn} of ${T.sideFrames}, any zone once ${LC.check.zoneReact} s old ${T.lateFrames - T.lateOn} of ${T.lateFrames}`); }
console.log('side zone off-screen frames by shape:', rules3.map((r) => `${r} strip ${total[r].miss_strip ?? 0} circle ${total[r].miss_circle ?? 0}`).join('  '));
console.log('\nby bot (covered / both fighters / foe zone on):');
for (const kind of ['human', 'roam', 'strafe']) console.log(`  ${kind.padEnd(7)} ${rules3.map((r) => { const B = byBot[`${kind}/${r}`]; return `${r} ${pct(B.covered, B.n)} / ${pct(B.both, B.n)} / ${pct(B.zoneOn, B.zoneFrames)}`; }).join('   ')}`);
const F = total.framing;
const problems = [];
if (F.covered / F.n >= 0.05) problems.push(`covered ${pct(F.covered, F.n)} (target < 5%)`);
if (F.both / F.n < 0.95) problems.push(`both fighters on screen ${pct(F.both, F.n)} (target >= 95%)`);
// A zone thrown off screen needs the camera to turn to it: judged once it is zoneReact s old (the strict columns are printed above).
if (F.lateOn < F.lateFrames) problems.push(`zones on screen ${pct(F.lateOn, F.lateFrames)} once ${LC.check.zoneReact} s old: ${F.lateFrames - F.lateOn} of ${F.lateFrames} frames missed (target 100%)`);
// The mouse always wins; reduced motion turns slower.
const probe = { apprentice: { x: 0, z: 0 }, ally: { x: 1, z: 1, rad: 0.5 }, foe: { x: 6, z: 0, rad: 0.5 }, zones: [], cam: { yaw: 0, pitch: 0.18, distance: 4.4 }, view: V };
if (frame({ ...probe, lookAgo: LC.after * 0.5 }, LC, DT) !== null) problems.push('frame() did not return null while the mouse was recent');
const fast = frame({ ...probe, lookAgo: Infinity, reduced: false }, LC, DT), slow = frame({ ...probe, lookAgo: Infinity, reduced: true }, LC, DT);
if (!(Math.abs(slow.yaw) < Math.abs(fast.yaw))) problems.push('reduced camera motion does not turn slower');
console.log(problems.length ? `\nframing problems:\n- ${problems.join('\n- ')}` : '\nframing: every target met (null while the mouse is recent; reduced turns slower).');
process.exit(problems.length ? 1 : 0);

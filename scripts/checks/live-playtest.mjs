// A recorded play-test of the live-fight TRIAL with REAL key events and human-ish timing: a bot
// that reacts ~0.35 s late, walks out of some rings with WASD, parries others with Space (with
// error), and commands moves with 1-4. Every 100 ms it records what a player would see: each
// fighter's screen position and size, whether the apprentice covers it, the ring, what is
// commandable, HP; screenshots every 2 s. Prints pacing numbers to judge the GAMEPLAY by.
// FOE + TEMPERAMENT pick the foe brain (default bramblehog territorial = brawler). The bot plays the
// whole kit: rolls (Shift tap) out of zones it cannot parry, presses Space on ~half of its own landings
// (Resonance), E when Bond is full, Q once the foe is under 25%.
//   EGG=0 FOE=thistlewisp TEMPERAMENT=skittish node scripts/browser.mjs scripts/checks/live-playtest.mjs "http://localhost:5180/?notitle&live"
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const FOE = `'${process.env.FOE || 'bramblehog'}', '${process.env.TEMPERAMENT || 'territorial'}'`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(${+(process.env.EGG ?? 0)}); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(9000);   // let the hatch notice clear
  // The bot and the recorder run inside the page on real timers.
  await page.eval(`(() => { const g = window.wildbond; const R = window.__rec = { raf: 0, rafT0: performance.now(), frames: [], done: false, decisions: [], rings: [], foeHits: [], acts: {}, ownLand: null }; const rafTick = () => { if (R.done) return; R.raf += 1; requestAnimationFrame(rafTick); }; requestAnimationFrame(rafTick);
    // Every foe outcome, with where the creature stood and how late the press was.
    const present = g.live.present.bind(g.live);
    g.live.present = (e) => { const F = g.live.fight; if (e.side === 'foe' && (e.type === 'hit' || e.type === 'dodged')) { const last = R.rings[R.rings.length - 1]; const ai = R.lastZone ?? {};
      R.foeHits.push({ t: +F.time.toFixed(2), shape: ai.shape, parryable: !!ai.parryable, type: e.type, grade: e.grade ?? null, amount: e.amount ?? 0, matched: !!last && last.start === +ai.start.toFixed(2), answer: last && last.start === +ai.start.toFixed(2) ? last.answer : 'unseen', pressedOff: ai.pressed == null ? null : +(ai.pressed - ai.impact).toFixed(3), dist: +Math.hypot(F.ally.at.x - ai.x, F.ally.at.z - ai.z).toFixed(2), r: ai.r }); }
      if (e.type === 'windup' && e.side === 'ally') R.ownLand = F.time + e.impactIn;
      if (['roll', 'seal', 'surge', 'resonance', 'recall', 'knockdown', 'evaded', 'leap', 'bark', 'enrage', 'refused'].includes(e.type)) R.acts[e.type] = (R.acts[e.type] || 0) + 1;
      return present(e); };
    const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    const tap = (code, ms = 70) => { key(code, true); setTimeout(() => key(code, false), ms); };
    let held = null; const hold = (code) => { if (held === code) return; if (held) key(held, false); held = code; if (code) key(code, true); };
    let seen = -1, plan = null, nextCmd = 0, rng = ${+(process.env.SEED ?? 1)};
    const rand = () => { rng = (rng * 16807) % 2147483647; return rng / 2147483647; };
    const ndc = (v, up = 0) => { const q = v.clone(); q.y += up; q.project(g.gfx.camera); return q; };
    const tick = () => {
      const L = g.live; if (!L.fight) return setTimeout(tick, 50);
      const F = L.fight, t = F.time; const z = F.threat(); if (z) R.lastZone = z;
      // What a player sees: the most urgent zone on the creature, whatever the foe brain or shape.
      const ai = z ? { state: 'windup', start: z.start, impact: z.impact, locked: z.locked, parryable: !!z.parryable, ring: { x: z.x, z: z.z, r: z.r } } : { state: 'none' };
      if (F.over) { hold(null); R.done = true; R.result = F.over; R.seconds = F.time; R.renderFps = +(R.raf / ((performance.now() - R.rafT0) / 1000)).toFixed(1); R.log = [...g.live.log]; R.foeDps = +((F.foe.maxHp - F.foe.hp) / Math.max(1, F.time)).toFixed(2); const pp = g.player.position; R.endDist = { centre: +Math.hypot(pp.x - F.centre.x, pp.z - F.centre.z).toFixed(1), foe: +Math.hypot(pp.x - F.foe.at.x, pp.z - F.foe.at.z).toFixed(1), leash: F.L.leash }; return; }
      // React to a new ring after ~0.35 s: 45% walk out (step sideways 0.2-0.46 s after the ring LOCKS), 40% parry, 15% ignore.
      if (ai.state === 'windup' && ai.start !== seen && t > ai.start + 0.35) {
        seen = ai.start; const r = rand(); plan = r < 0.45 ? { k: 'walk', until: ai.impact + 0.2, code: (() => { /* a person steps back toward the fight, not away: the side whose camera-right points at the centre, 75% of the time */ const pp = g.player.position, cr = g.player.cam.groundRight(); const toward = (F.centre.x - pp.x) * cr.x + (F.centre.z - pp.z) * cr.z > 0 ? 'KeyD' : 'KeyA'; return rand() < 0.75 ? toward : toward === 'KeyD' ? 'KeyA' : 'KeyD'; })(), react: 0.2 + rand() * 0.26 } : r < 0.85 ? { k: 'parry', at: ai.impact - 0.05 + (rand() - 0.5) * 0.18 } : { k: 'ignore' };
        if (plan.k === 'parry' && !ai.parryable) plan = { k: 'roll', react: 0.2 + rand() * 0.26, code: rand() < 0.5 ? 'KeyA' : 'KeyD' };
        R.decisions.push({ t: +t.toFixed(2), what: plan.k });
        R.rings.push({ answer: plan.k, phase: F.ally.act?.phase ?? 'heel', ring: { ...ai.ring }, start: +ai.start.toFixed(2), impact: +ai.impact.toFixed(2), seenAt: +t.toFixed(2) });
      }
      if (plan?.k === 'walk') { if (ai.locked && plan.lockAt === undefined) plan.lockAt = t; if (t >= plan.until) { hold(null); plan = null; } else if (plan.lockAt !== undefined && t >= plan.lockAt + plan.react) hold(plan.code); }
      if (plan?.k === 'parry' && t >= plan.at) { tap('Space'); plan = null; }
      if (plan?.k === 'roll') { if (ai.locked && plan.lockAt === undefined) plan.lockAt = t; if (plan.lockAt !== undefined && t >= plan.lockAt + plan.react) { key(plan.code, true); tap('ShiftLeft', 80); setTimeout(() => key(plan.code, false), 300); plan = null; } }
      // Resonance: Space as about half of its own hits land (timing error ~0.06 s), unless a parry is due.
      if (R.ownLand !== null && t >= R.ownLand - 0.04 + (rand() - 0.5) * 0.06) { if (rand() < 0.5 && plan?.k !== 'parry') tap('Space'); R.ownLand = null; }
      const vv = F.view();
      if (vv.bond >= vv.bondMax && ai.state !== 'windup') tap('KeyE');
      if (vv.controls?.seal && vv.foe.hp / vv.foe.maxHp < 0.25 && vv.controls.seal.cool <= 0 && !vv.controls.down && rand() < 0.02) tap('KeyQ');
      // Command: think every 0.6 s, not into a ring about to close.
      if (t >= nextCmd && !F.ally.act) { nextCmd = t + 0.6; const v = F.view(); const busy = ai.state === 'windup' && ai.impact - t < 0.9;
        const ready = v.moves.map((m, i) => ({ ...m, i })).filter((m) => m.cool <= 0);
        if (!busy && ready.length) { const pick = ready[Math.floor(rand() * ready.length)]; tap('Digit' + (pick.i + 1)); R.decisions.push({ t: +t.toFixed(2), what: 'cmd' + (pick.i + 1) }); } }
      setTimeout(tick, 16);
    };
    const rec = () => { const L = g.live; if (!L.fight || R.done) return; const F = L.fight; const cam = g.gfx.camera;
      const a = g.companion.built.group, f = L.creature.group, p = g.player.position;
      const box = (grp, h) => { const lo = ndc(grp.position), hi = ndc(grp.position, h); return { x: +lo.x.toFixed(2), y0: +lo.y.toFixed(2), y1: +hi.y.toFixed(2), in: lo.z < 1 && Math.abs(lo.x) < 1 && lo.y > -1 && hi.y < 1 }; };
      const pa = ndc(p), ph = ndc(p, 1.5);
      const A = box(a, (g.companion.built.height ?? 0.5)), Fo = box(f, (L.creature.built.height ?? 0.5) * f.scale.x);
      // Covered: inside his silhouette's column and overlapping his height on screen (he is nearer the camera).
      const covered = (b) => Math.abs(b.x - pa.x) < 0.08 && b.y0 < ph.y && b.y1 > pa.y;
      const v = F.view();
      R.frames.push({ t: +F.time.toFixed(2), ally: A, foe: Fo, allyCovered: covered(A) && a.position.distanceTo(cam.position) > p.distanceTo(cam.position), foeCovered: covered(Fo) && f.position.distanceTo(cam.position) > p.distanceTo(cam.position),
        ring: v.ring ? { left: +v.ring.left.toFixed(2) } : null, ready: v.moves.filter((m) => m.cool <= 0).length, acting: !!F.ally.act, hp: [v.ally.hp, v.ally.maxHp, v.foe.hp, v.foe.maxHp],
        gap: +Math.hypot(F.ally.at.x - F.foe.at.x, F.ally.at.z - F.foe.at.z).toFixed(1), foeState: F.threat() ? 'windup' : F.foe.ai.state, allyPhase: F.ally.act?.phase ?? 'heel' });
      setTimeout(rec, 100); };
    g.live.autoCommand = null; g.live.autoParry = null; g.debugLive(${FOE}); setTimeout(tick, 100); setTimeout(rec, 200);
  })()`);
  const shots = [];
  for (let i = 0; i < 40; i += 1) {
    const done = await page.eval('window.__rec.done');
    if (done) break;
    const f = `${OUT}/live-play-${String(i).padStart(2, '0')}.png`; await page.shot(f, CLIP); shots.push(f);
    await sleep(2000);
  }
  await page.waitFor('window.__rec.done', 120000).catch(() => {});
  const R = await page.eval('window.__rec');
  const fr = R.frames, n = fr.length || 1;
  const share = (fn) => +(fr.filter(fn).length / n).toFixed(2);
  // Dead time: no ring on the ground AND nothing to command (all cooling or creature busy running in).
  const dead = share((f) => !f.ring && f.ready === 0);
  const idle = share((f) => !f.ring && !f.acting);
  const summary = {
    result: R.result, seconds: R.seconds && +R.seconds.toFixed(1), frames: fr.length,
    allyOnScreen: share((f) => f.ally.in), foeOnScreen: share((f) => f.foe.in), allyCovered: share((f) => f.allyCovered), foeCovered: share((f) => f.foeCovered),
    foeHeightNdc: +(fr.reduce((s, f) => s + (f.foe.y1 - f.foe.y0), 0) / n).toFixed(3), allyHeightNdc: +(fr.reduce((s, f) => s + (f.ally.y1 - f.ally.y0), 0) / n).toFixed(3),
    ringShare: share((f) => f.ring), deadShare: dead, idleShare: idle, runningIn: share((f) => f.allyPhase === 'approach'),
    medianGap: [...fr.map((f) => f.gap)].sort((a, b) => a - b)[n >> 1],
    foeStates: Object.fromEntries(['rest', 'stagger', 'approach', 'windup', 'choose'].map((s) => [s, share((f) => f.foeState === s)])),
    byShape: R.foeHits.reduce((o, h) => { const k = (h.shape ?? '?') + (h.parryable ? '' : '!'); o[k] ??= { hit: 0, dodged: 0, parried: 0 }; if (h.type === 'dodged') o[k].dodged += 1; else if (h.grade === 'perfect' || h.grade === 'resonant') o[k].parried += 1; else o[k].hit += 1; return o; }, {}),
    acts: R.acts,
    renderFps: R.renderFps, breakOffs: (R.log ?? []).filter((x) => x === 'break-off').length, fizzles: (R.log ?? []).filter((x) => x === 'fizzle').length, foeDps: R.foeDps, endDist: R.endDist,
    decisions: R.decisions.length, decisionKinds: R.decisions.reduce((o, d) => ((o[d.what] = (o[d.what] || 0) + 1), o), {}),
  };
  return { summary, log: [...new Set(window_safe(await page.eval('window.wildbond.live.log')))], hpTrack: fr.filter((_, i) => i % 20 === 0).map((f) => [f.t, ...f.hp]), shots: shots.length, firstShots: shots.slice(0, 3) };
}
function window_safe(x) { return Array.isArray(x) ? x : []; }

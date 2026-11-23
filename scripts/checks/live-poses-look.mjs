// Live fight body language in game: starts a scripted fight and samples both fighters' groups every
// 50 ms (pitch, roll, squash, offset from the core's position), plus screenshots at a foe wind-up,
// its impact and the ally's own lunge. Pass = poses move both bodies, stay small, and settle to rest.
//   node scripts/browser.mjs scripts/checks/live-poses-look.mjs "http://localhost:5180/?notitle&live"
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const FOE = `'${process.env.FOE || 'bramblehog'}', '${process.env.TEMPERAMENT || 'territorial'}'`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(${+(process.env.EGG ?? 0)}); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true);
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(2500);
  const programs0 = await page.eval(`(() => { const p = window.wildbond.gfx.renderer._pipelines?.programs; return p ? { v: p.vertex.size, f: p.fragment.size } : null; })()`);
  await page.eval(`(() => { const g = window.wildbond; const L = g.live;
    L.autoCommand = (F) => { if (F.ally.act) return null; const i = F.view().moves.findIndex((m) => m.cool <= 0); return i >= 0 ? i : null; };
    L.autoParry = (F) => { const z = F.threat(); return z && z.parryable && z.pressed === null && F.time >= z.impact - 0.05 ? F.time : null; };
    L.autoApprentice = null;
    return g.debugLive(${FOE}); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  // Sampler inside the page; shots taken from here when a moment comes up.
  await page.eval(`(() => { const g = window.wildbond; const L = g.live; const S = window.__poses = { rows: [], marks: {} };
    const groups = { ally: g.companion.built.group, foe: L.creature.group };
    S.timer = setInterval(() => { const F = L.fight; if (!F || !L.active) return;
      const row = { t: +F.time.toFixed(2) };
      for (const side of ['ally', 'foe']) { const grp = groups[side]; const at = F[side].at; const b = L.baseScale[side];
        row[side] = { pitch: +grp.rotation.x.toFixed(3), roll: +grp.rotation.z.toFixed(3), squash: +(grp.scale.y / b).toFixed(3), off: +Math.hypot(grp.position.x - at.x, grp.position.z - at.z).toFixed(3) }; }
      const z = F.threat(); if (z && !S.marks.windup && z.impact - F.time > 0.4) S.marks.windup = F.time;
      if (z && !S.marks.impact && z.impact - F.time < 0.06) S.marks.impact = F.time;
      if (F.ally.act && !S.marks.lunge) S.marks.lunge = F.time;
      // Can you SEE your creature? off = outside the frame or behind the camera; hid = its centre inside the apprentice's screen box and farther.
      const P = (o, up) => o.clone().setY(o.y + up).project(g.gfx.camera);
      const c = P(g.companion.built.group.position, 0.25), a0 = P(g.player.position, 0.1), a1 = P(g.player.position, 1.5);
      row.vis = c.z > 1 || Math.abs(c.x) > 1 || Math.abs(c.y) > 1 ? 'off' : (c.z > a0.z && Math.abs(c.x - a0.x) < 0.07 && c.y > a0.y - 0.02 && c.y < a1.y) ? 'hid' : (() => { /* behind the foe: farther than it and its centre inside the foe's own on-screen half-width (from the core's body radius along camera right), so a far, small foe is judged at its real size */ const fp = L.creature.group.position, f = P(fp, 0.3), r = F.foe.rad; const cr = g.player.cam.groundRight(); const e = fp.clone().add(new g.THREE.Vector3(cr.x * r, 0, cr.z * r)); const hw = Math.abs(P(e, 0.3).x - f.x); return c.z > f.z && Math.abs(c.x - f.x) < 0.7 * hw && Math.abs(c.y - f.y) < 3 * hw ? 'foe' : 'ok'; })();
      S.rows.push(row); }, 50); })()`);
  const shots = [];
  for (const m of ['lunge', 'windup', 'impact']) {
    const ok = await page.waitFor(`window.__poses.marks.${m} !== undefined || window.wildbond.live.fight.over`, 30000).then(() => true).catch(() => false);
    if (ok) { const f = `${OUT}/live-pose-${m}.png`; await page.shot(f); shots.push(f); }
  }
  await page.waitFor(`window.wildbond.live.fight.over`, 120000).catch(() => {});
  await sleep(1500);
  const res = await page.eval(`(() => { const g = window.wildbond; const S = window.__poses; clearInterval(S.timer);
    const R = S.rows; const max = (side, k) => Math.max(...R.map((r) => Math.abs(r[side][k] - (k === 'squash' ? 1 : 0))));
    const moving = (side) => R.filter((r) => Math.abs(r[side].pitch) > 0.02 || Math.abs(r[side].roll) > 0.02 || Math.abs(r[side].squash - 1) > 0.02 || r[side].off > 0.03).length / Math.max(1, R.length);
    const c = g.companion.built.group;
    const vis = (k) => +(R.filter((r) => r.vis === k).length / Math.max(1, R.length)).toFixed(3);
    return { frames: R.length, seen: { off: vis('off'), hid: vis('hid'), behindFoe: vis('foe') }, tips: g.live.help.shown ?? null, result: g.live.fight.over, ally: { moving: +moving('ally').toFixed(2), pitch: max('ally', 'pitch'), roll: max('ally', 'roll'), squash: max('ally', 'squash'), off: max('ally', 'off') },
      foe: { moving: +moving('foe').toFixed(2), pitch: max('foe', 'pitch'), roll: max('foe', 'roll'), squash: max('foe', 'squash'), off: max('foe', 'off') },
      afterExit: { mode: g.modes.name, rx: c.rotation.x, rz: c.rotation.z, scale: c.scale.x },
      programs: (() => { const p = g.gfx.renderer._pipelines?.programs; return p ? { v: p.vertex.size, f: p.fragment.size } : null; })() }; })()`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 15000).catch(() => {});
  const after = await page.eval(`(() => { const c = window.wildbond.companion.built.group; return { mode: window.wildbond.modes.name, rx: c.rotation.x, rz: c.rotation.z, scale: c.scale.x }; })()`);
  const sane = (s) => s.pitch <= 0.71 && s.roll <= 0.41 && s.squash < 0.35 && s.off < 1.2;
  const pass = res.seen.behindFoe < 0.1 && res.ally.moving > 0.05 && res.foe.moving > 0.05 && sane(res.ally) && sane(res.foe) && after.rx === 0 && after.rz === 0
    && JSON.stringify(res.programs) === JSON.stringify(programs0);
  return { pass, programs0, ...res, after, shots };
}

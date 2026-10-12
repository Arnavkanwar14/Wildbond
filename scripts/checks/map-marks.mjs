// Errand objectives on the map (data/settings.json map.errand): a diamond where an unmet goal is,
// a ring on the villager owed once it is met, and nothing at all once the errand is done. Opens
// the map with M and shoots it, so the markers can be looked at as well as counted.
//
//   node scripts/browser.mjs scripts/checks/map-marks.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/audit';

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 120000);
  const out = await page.eval(`(async () => {
    const g = window.wildbond;
    const run = async (secs) => {
      const end = g.loop.time + secs;
      while (g.loop.time < end) { g.loop.advance(0.1, { render: false }); await new Promise((r) => setTimeout(r, 0)); }
    };
    const press = async (code) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      await run(0.2);
      window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      await run(0.2);
    };
    g.prologue.choose(0);
    await run(2);
    g.wild.enabled = false;
    const r = { issues: [] };
    r.beforeAnyErrand = g.errands.mapMarks().length;
    if (r.beforeAnyErrand) r.issues.push('errands no one has offered are already on the map');
    // Accept all three, the way talking to each villager does.
    for (const id of ['rillfin', 'glowcap', 'ink']) g.errands.state()[id] = 'active';
    g.errands.refresh();
    r.active = g.errands.mapMarks();
    if (r.active.length !== 3) r.issues.push('3 active errands drew ' + r.active.length + ' marks');
    if (!r.active.every((m) => m.kind === 'goal')) r.issues.push('an unmet goal points at a villager instead of the goal');
    // A goal met turns its mark into the villager owed.
    g.seen.add('rillfin');
    g.errands.state().ink = 'carrying';
    const after = g.errands.mapMarks();
    r.returns = after.filter((m) => m.kind === 'return').map((m) => m.label);
    if (r.returns.length !== 2) r.issues.push('two met goals drew ' + r.returns.length + ' return marks');
    // A finished errand leaves the map.
    g.errands.state().rillfin = 'done';
    r.afterDone = g.errands.mapMarks().length;
    if (r.afterDone !== 2) r.issues.push('a finished errand still has a mark (' + r.afterDone + ' left)');
    // Every mark has to be somewhere on the map and worth reading.
    const span = g.field.cfg.size ?? 512;
    for (const m of after) {
      if (!Number.isFinite(m.x) || !Number.isFinite(m.z)) r.issues.push('mark ' + m.label + ' has no position');
      if (Math.abs(m.x) > span || Math.abs(m.z) > span) r.issues.push('mark ' + m.label + ' is off the map at ' + m.x + ',' + m.z);
      if (!m.label) r.issues.push('a mark has no label');
    }
    await press('KeyM');
    await run(0.4);
    r.mapOpen = g.screens.mode === 'map';
    if (!r.mapOpen) r.issues.push('M did not open the map');
    r.marks = after;
    return r;
  })()`, 300000);
  await page.shot(`${OUT}/map-marks.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.6 });
  out.consoleErrors = page.console.filter((l) => /error|uncaught/i.test(l)).slice(0, 5);
  return out;
}

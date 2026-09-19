// Phase C2 check: every body plan shows a face (lids, brows, mouth); expressions change it.
//   node scripts/browser.mjs scripts/checks/c2-faces.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLOSE = { x: 500, y: 120, width: 600, height: 480, scale: 0.6 };
// cinderlet (serpent), tuskit + zephling (quadruped), emberfly (moth), thistlewisp (puff), glowcap (mushroom), rillfin + mirebloom (lowbody)
const SHOTS = [['cinderlet', 'idle'], ['tuskit', 'idle'], ['zephling', 'idle'], ['zephling', 'happy'], ['zephling', 'hurt'], ['zephling', 'angry'], ['emberfly', 'idle'], ['thistlewisp', 'idle'], ['glowcap', 'idle'], ['rillfin', 'idle'], ['mirebloom', 'idle']];

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const out = { faces: {} };
  await page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); g.debug.toggle(false); if (g.prologue.active) g.prologue.choose(2);
    g.flying = g.lineup.toggle(); g.sky.hour = 11; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment(); g.gfx.grade.snap('emberwick');
    for (const e of g.lineup.entries) e.label.hidden = true;
    window.__show = async (id, expr) => {
      const i = g.lineup.entries.findIndex((e) => e.c.id === id); const e = g.lineup.entries[i];
      e.c.face?.express(expr);
      for (let k = 0; k < 40; k += 1) { e.c.secondary(10 + k / 60, 0); }
      g.lineup.focus(i); g.lineup.update(1 / 60, g.gfx.camera);
      for (let k = 0; k < 3; k += 1) { g.gfx.render(); await g.gfx.renderer.backend.device.queue.onSubmittedWorkDone(); }
      return Boolean(e.c.face);
    };
  })()`, 180000);
  for (const [id, expr] of SHOTS) {
    out.faces[`${id}-${expr}`] = await page.eval(`window.__show('${id}', '${expr}')`, 60000);
    await sleep(200);
    await page.shot(`${OUT}/c2-${id}-${expr}.png`, CLOSE);
  }
  out.errors = [...new Set(page.console.filter((l) => /error|exception/i.test(l)).map((l) => l.slice(0, 240)))].slice(0, 6);
  return out;
}

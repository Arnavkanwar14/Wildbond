// Phase C1 check: every species sculpts (time, size), boots clean, and close-ups at noon.
//   node scripts/browser.mjs scripts/checks/c1-bodies.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIDE = { x: 0, y: 0, width: 1600, height: 755, scale: 0.55 };
const CLOSE = { x: 450, y: 97, width: 700, height: 560, scale: 0.6 };
const FOCUS = (process.env.FOCUS || '0,1,2,5,7,9,12,14,17').split(',').map(Number);

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const out = {};
  out.species = await page.eval(`(async () => {
    const { buildCreature, SPECIES_IDS } = await import('/src/art/creatures.js');
    const rows = {};
    for (const id of SPECIES_IDS) {
      const t = performance.now(); const c = buildCreature(id); const ms = Math.round(performance.now() - t);
      const again = performance.now(); buildCreature(id); const cached = Math.round(performance.now() - again);
      let tris = 0; c.group.traverse((o) => { if (o.isSkinnedMesh && !o.userData.outline) tris += o.geometry.index.count / 3; });
      rows[id] = { firstMs: ms, cachedMs: cached, tris, height: +c.height.toFixed(2) };
    }
    return rows;
  })()`, 300000);
  await page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); g.debug.toggle(false); if (g.prologue.active) g.prologue.choose(2);
    g.flying = g.lineup.toggle(); g.sky.hour = 11; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment(); g.gfx.grade.snap('emberwick');
    window.__frame = async () => { for (let k = 0; k < 3; k += 1) { g.gfx.render(); await g.gfx.renderer.backend.device.queue.onSubmittedWorkDone(); } };
    g.lineup.update(1 / 60, g.gfx.camera); await window.__frame();
  })()`, 180000);
  await sleep(300);
  await page.shot(`${OUT}/c1-lineup.png`, WIDE);
  out.order = await page.eval('window.wildbond.lineup.entries.map((e) => e.c.id)');
  for (const i of FOCUS) {
    await page.eval(`(async () => { const g = window.wildbond; for (const e of g.lineup.entries) e.label.hidden = true; g.lineup.focus(${i}); g.lineup.update(1 / 60, g.gfx.camera); await window.__frame(); })()`, 60000);
    await sleep(200);
    await page.shot(`${OUT}/c1-${String(i).padStart(2, '0')}.png`, CLOSE);
  }
  out.errors = [...new Set(page.console.filter((l) => /error|exception/i.test(l)).map((l) => l.slice(0, 240)))].slice(0, 6);
  return out;
}
